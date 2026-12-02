import { z } from 'zod';
import type { Queryable } from '../db/index.ts';
import { forbidden, conflict } from '../http/router.ts';

const uuid=z.string().uuid().transform(v=>v.toLowerCase());
const localId=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const revision=z.number().int().min(1).max(10000);
const ms=z.number().int().safe().nonnegative();
const stamp=z.string().regex(/^[A-Za-z0-9_:-]{1,160}$/);
const scopeSchema=z.object({actorId:uuid,organizationId:uuid,ownerId:uuid,
  vehicleId:uuid,sheetId:uuid,revision,defectId:localId}).strict();
export type ClosureScope=z.infer<typeof scopeSchema>;
const mappingSchema=z.object({scope:scopeSchema,canonicalDefectId:uuid,
  bindingId:uuid,authorityStamp:stamp,bindingStamp:stamp,confirmedAtMs:ms}).strict();
type Mapping=z.infer<typeof mappingSchema>;
type StoredEvent={sequence:number;event_id:string;actor_id:string;at_ms:string|number;payload:unknown};
const projectionSchema=z.object({ownerId:uuid,vehicleId:uuid,defectId:uuid,
  status:z.enum(['open','deferred','in_repair','awaiting_confirmation','resolved']),
  confirmationRef:uuid.nullable(),repairEvidenceRef:uuid.nullable(),repairRef:uuid.nullable(),
  resolvedAtMs:ms.nullable()}).passthrough();
const proofSchema=z.object({scope:scopeSchema,bindingId:uuid,canonicalDefectId:uuid,
  authorityStamp:stamp,bindingStamp:stamp,version:z.number().int().min(1).max(1000),
  confirmationEventId:uuid,reviewerId:uuid,confirmationRef:uuid,
  repairRef:uuid,repairEvidenceRef:uuid,resolvedAtMs:ms,verified:z.literal(true)}).strict();
export type CanonicalClosureProof=z.infer<typeof proofSchema>;

// Call only inside the existing locked organization/vehicle authorization
// transaction. Mapping and proof must be obtained independently from canonical
// records, not generated from the caller or from a matching description.
// The policy must bind the live session, historical actor and reviewer rights,
// exact occurrence, actual repair and evidence; stamps must be monotonic.
export interface DefectClosurePolicy {
  mapping(q:Queryable,scope:ClosureScope):Promise<unknown>;
  verify(q:Queryable,challenge:Omit<CanonicalClosureProof,'verified'>):Promise<unknown>;
}
// Wire to the EXISTING decodeFleetDefectEvents + projectFleetDefect after
// reconciliation with the mechanic workspace. No second lifecycle implementation.
export interface CanonicalDefectProjector {
  project(scope:{organizationId:string;vehicleId:string;defectId:string},
    rows:StoredEvent[],asOfMs:number):unknown;
}
function equal<T extends object>(a:T,b:T) {
  return JSON.stringify(a)===JSON.stringify(b);
}
async function mapping(q:Queryable,policy:DefectClosurePolicy,s:ClosureScope) {
  const p=mappingSchema.safeParse(await policy.mapping(q,s));
  if(!p.success||!equal(s,p.data.scope))throw forbidden();
  return p.data;
}
async function rows(q:Queryable,m:Mapping) {
  const args=[m.scope.organizationId,m.scope.vehicleId,m.canonicalDefectId];
  const exists=await q.one<{defect_id:string}>(
    'select defect_id from fleet_defects where organization_id=$1 and vehicle_id=$2 and defect_id=$3 for share',args);
  if(exists?.defect_id!==m.canonicalDefectId)throw conflict('canonical_defect_unavailable');
  const events=await q.query<StoredEvent>(
    `select sequence,event_id,actor_id,at_ms,payload from fleet_defect_events
      where organization_id=$1 and vehicle_id=$2 and defect_id=$3 order by sequence limit 1001`,args);
  if(!events.length||events.length>1000||events.some((e,i)=>e.sequence!==i+1))
    throw conflict('canonical_defect_history');
  return events;
}
const confirmed=z.object({kind:z.literal('confirmed'),evidenceRef:uuid,reason:z.string().trim().min(1).max(2000)}).strict();

export class FleetDefectCanonicalClosure {
  constructor(private readonly policy:DefectClosurePolicy,private readonly projector:CanonicalDefectProjector) {}
  async read(q:Queryable,rawScope:ClosureScope,rawNow:number):Promise<
    {status:'not_confirmed'}|{status:'verified';proof:CanonicalClosureProof}> {
    const scope=scopeSchema.parse(rawScope),now=ms.parse(rawNow);
    const m=await mapping(q,this.policy,scope);
    if(m.confirmedAtMs>now)throw conflict('canonical_defect_mapping_time');
    const history=await rows(q,m),digest=JSON.stringify(history);
    const p=projectionSchema.safeParse(this.projector.project({organizationId:scope.organizationId,
      vehicleId:scope.vehicleId,defectId:m.canonicalDefectId},history,now));
    if(!p.success||p.data.ownerId!==scope.organizationId||p.data.vehicleId!==scope.vehicleId||
      p.data.defectId!==m.canonicalDefectId)throw conflict('canonical_defect_projection');
    const finish=async()=>{
      const again=await rows(q,m);
      const current=await mapping(q,this.policy,scope);
      if(JSON.stringify(again)!==digest||!equal(m,current))throw conflict('canonical_defect_changed');
    };
    if(p.data.status!=='resolved') { await finish();return {status:'not_confirmed'}; }
    const last=history[history.length-1]!,event=confirmed.safeParse(last.payload);
    const at=Number(last.at_ms),reviewer=uuid.safeParse(last.actor_id),eventId=uuid.safeParse(last.event_id);
    if(!event.success||!reviewer.success||!eventId.success||!ms.safeParse(at).success||
      at<m.confirmedAtMs||at>now||p.data.resolvedAtMs!==at||
      p.data.confirmationRef!==event.data.evidenceRef||!p.data.repairEvidenceRef||!p.data.repairRef)
      throw conflict('canonical_defect_confirmation_mismatch');
    const challenge:Omit<CanonicalClosureProof,'verified'>={scope,bindingId:m.bindingId,
      canonicalDefectId:m.canonicalDefectId,authorityStamp:m.authorityStamp,bindingStamp:m.bindingStamp,
      version:history.length,confirmationEventId:eventId.data,reviewerId:reviewer.data,
      confirmationRef:event.data.evidenceRef,repairRef:p.data.repairRef,
      repairEvidenceRef:p.data.repairEvidenceRef,resolvedAtMs:at};
    const proof=proofSchema.safeParse(await this.policy.verify(q,challenge));
    if(!proof.success||!equal({...challenge,verified:true},proof.data))throw forbidden();
    await finish();
    // The policy must hold evidence locks through transaction completion;
    // a repeat verification also rejects a changed/revoked proof before return.
    const final=proofSchema.safeParse(await this.policy.verify(q,challenge));
    if(!final.success||!equal(proof.data,final.data))throw conflict('canonical_defect_evidence_changed');
    return {status:'verified',proof:final.data};
  }
}
