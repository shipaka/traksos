import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import {conflict,forbidden} from '../http/router.ts';
import type {CanonicalClosureProof,CanonicalDefectProjector} from './fleetDefectCanonicalClosure.ts';

const id=z.string().uuid().transform(v=>v.toLowerCase());
const ms=z.number().int().safe().nonnegative();
type StoredRow={sequence:number;event_id:string;actor_id:string;at_ms:string|number;payload:unknown};
type RepairScope={organizationId:string;vehicleId:string;repairId:string};
type Challenge=Omit<CanonicalClosureProof,'verified'>;
const projection=z.object({organizationId:id,vehicleId:id,repairId:id,
  recordType:z.literal('internal_repair'),state:z.literal('confirmed'),
  version:z.number().int().min(1).max(1000),defectIds:z.array(id).max(100),
  confirmedAtMs:ms,confirmedBy:id,confirmationRef:id,reportedBy:id,
  report:z.object({finishedAtMs:ms,evidenceRef:id}).passthrough(),
  platformOrderCreated:z.literal(false),stockMovementCreated:z.literal(false),
  financialOperationCreated:z.literal(false),roadworthinessAssessed:z.literal(false)}).passthrough();
const attestationSchema=z.object({verified:z.literal(true),authorityStamp:z.string().min(1).max(160),
  bindingStamp:z.string().min(1).max(160),confirmationEventId:id,repairId:id,
  repairVersion:z.number().int().min(1).max(1000),repairConfirmationRef:id,
  repairReportRef:id,defectConfirmationRef:id,canonicalDefectId:id,repairConfirmedBy:id,
  defectReviewerId:id,repairConfirmedAtMs:ms}).strict();
type Attestation=Omit<z.infer<typeof attestationSchema>,'verified'>;
export interface InternalRepairProjector {
  project(scope:RepairScope,rows:StoredRow[],asOfMs:number):unknown;
}
export interface RepairEvidenceAuthority {
  // Independently verify the exact occurrence binding, the repair report
  // and its confirmation, defect verification proof, live session and
  // historical grants. Hold authority/evidence locks until transaction end.
  verify(q:Queryable,challenge:Challenge,repair:Attestation):Promise<unknown>;
}
// Compose the existing canonical decoders and projectors without a second
// state machine. At integration inject decodeFleetDefectEvents/projectFleetDefect
// and decodeFleetInternalRepairEvents/projectFleetInternalRepair from #342.
export function canonicalDefectProjector<E>(
  decode:(rows:StoredRow[])=>E[],
  project:(key:{ownerId:string;vehicleId:string;defectId:string},events:E[],now:number)=>unknown
):CanonicalDefectProjector{
  return {project:(s,rows,now)=>project({ownerId:s.organizationId,vehicleId:s.vehicleId,
    defectId:s.defectId},decode(rows),now)};
}
export function canonicalRepairProjector<E>(
  decode:(rows:StoredRow[])=>E[],
  project:(scope:RepairScope,events:E[],now:number)=>unknown
):InternalRepairProjector{
  return {project:(s,rows,now)=>project(s,decode(rows),now)};
}
async function readRows(q:Queryable,s:RepairScope){
  const args=[s.organizationId,s.vehicleId,s.repairId];
  const found=await q.one<{repair_id:string}>(
    'select repair_id from fleet_internal_repairs where organization_id=$1 and vehicle_id=$2 and repair_id=$3 for share',args);
  if(found?.repair_id!==s.repairId)throw conflict('defect_repair_unavailable');
  const rows=await q.query<StoredRow>(
    `select sequence,event_id,actor_id,at_ms,payload from fleet_internal_repair_events
      where organization_id=$1 and vehicle_id=$2 and repair_id=$3 order by sequence limit 1001`,args);
  if(!rows.length||rows.length>1000||rows.some((r,i)=>r.sequence!==i+1))
    throw conflict('defect_repair_history');
  return rows;
}
function matches(a:Attestation,b:z.infer<typeof attestationSchema>){
  return (Object.keys(a) as (keyof Attestation)[]).every(k=>a[k]===b[k]);
}
const confirmation=z.object({kind:z.literal('confirmed'),basis:z.string().trim().min(1).max(2000),
  evidenceRef:id}).strict();

// Only for the internal-repair evidence path. External order completion is
// not a substitute. Caller MUST hold the common organization mutation gate
// before canonical defect/repair locks, with the live authorization fence.
export class FleetDefectInternalRepairProof {
  constructor(private readonly projector:InternalRepairProjector,
    private readonly authority:RepairEvidenceAuthority){}
  async verify(q:Queryable,c:Challenge):Promise<CanonicalClosureProof>{
    const s={organizationId:id.parse(c.scope.organizationId),vehicleId:id.parse(c.scope.vehicleId),
      repairId:id.parse(c.repairRef)};
    const asOf=ms.parse(c.resolvedAtMs);
    const rows=await readRows(q,s),digest=JSON.stringify(rows);
    const p=projection.safeParse(this.projector.project(s,rows,asOf));
    if(!p.success)throw conflict('defect_repair_not_confirmed');
    const r=p.data,last=rows[rows.length-1]!,event=confirmation.safeParse(last.payload);
    if(r.organizationId!==s.organizationId||r.vehicleId!==s.vehicleId||r.repairId!==s.repairId||
      r.version!==rows.length||!r.defectIds.includes(c.canonicalDefectId)||
      new Set(r.defectIds).size!==r.defectIds.length||r.report.evidenceRef!==c.repairEvidenceRef||
      r.report.finishedAtMs>r.confirmedAtMs||r.confirmedAtMs>asOf||r.confirmedBy===r.reportedBy||
      !event.success||event.data.evidenceRef!==r.confirmationRef||
      Number(last.at_ms)!==r.confirmedAtMs||last.actor_id!==r.confirmedBy)
      throw conflict('defect_repair_binding_mismatch');
    const a:Attestation={authorityStamp:c.authorityStamp,bindingStamp:c.bindingStamp,
      confirmationEventId:c.confirmationEventId,repairId:s.repairId,repairVersion:r.version,
      repairConfirmationRef:r.confirmationRef,repairReportRef:r.report.evidenceRef,
      defectConfirmationRef:c.confirmationRef,canonicalDefectId:c.canonicalDefectId,
      repairConfirmedBy:r.confirmedBy,defectReviewerId:c.reviewerId,repairConfirmedAtMs:r.confirmedAtMs};
    const first=attestationSchema.safeParse(await this.authority.verify(q,c,a));
    if(!first.success||!matches(a,first.data))throw forbidden();
    if(JSON.stringify(await readRows(q,s))!==digest)throw conflict('defect_repair_changed');
    const lastProof=attestationSchema.safeParse(await this.authority.verify(q,c,a));
    if(!lastProof.success||!matches(a,lastProof.data))throw conflict('defect_repair_evidence_changed');
    return {...c,verified:true};
  }
}
