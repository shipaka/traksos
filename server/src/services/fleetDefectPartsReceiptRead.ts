import { z } from 'zod';
import type { Queryable } from '../db/index.ts';
import { forbidden, notFound, conflict } from '../http/router.ts';
import type { DefectOrganizationGrant, DefectOrganizationRequest, DefectOrganizationAuthorizer } from './fleetOrganizationDefectRead.ts';

const uuid=z.string().uuid().transform(v=>v.toLowerCase());
const filter=z.union([
  z.object({requestId:uuid}).strict(),
  z.object({beforeEventId:uuid.nullable()}).strict(),
]);
const rev=z.number().int().min(1).max(10000);
type Scope=Readonly<{actorId:string;ownerId:string;organizationId:string;vehicleId:string;
  sheetId:string;revision:number;membershipId:string;vehicleScopeId:string}>;
type Row={id:string;request_id:string;created_at:string|Date};
const PAGE=20;
const values=(s:Scope)=>[s.organizationId,s.ownerId,s.vehicleId,s.sheetId,s.revision,s.actorId];
const columns='e.id,e.request_id,e.created_at';
const where='e.organization_id=$1 and e.owner_id=$2 and e.vehicle_id=$3 and e.sheet_id=$4 and e.revision=$5 and e.actor_id=$6';
export interface DefectPartsReceiptPolicy{
  // Independent historical receipt disclosure right, live session and
  // organization/vehicle membership. Not a grant to read review contents
  // or write evidence. All checks under the same canonical #345 locks.
  authorize(q:Queryable,s:Scope):Promise<boolean>;
}
function grantMatches(req:DefectOrganizationRequest,g:DefectOrganizationGrant){
  return g.canReadDefectSheets===true&&g.actorId===req.actor.id&&g.organizationId===req.organizationId&&
    g.vehicleId===req.vehicleId&&[g.legacyOwnerId,g.membershipId,g.vehicleScopeId].every(v=>uuid.safeParse(v).success&&v===v.toLowerCase());
}
function dto(row:Row,s:Scope){
  const eventId=uuid.parse(row.id),requestId=uuid.parse(row.request_id);
  const createdAt=new Date(row.created_at);
  if(!Number.isFinite(createdAt.getTime()))throw conflict('invalid_receipt_history');
  return {eventId,requestId,sheetId:s.sheetId,revision:s.revision,recordedAt:createdAt.toISOString()};
}
export class FleetDefectPartsReceiptRead{
  constructor(private readonly authorizer:DefectOrganizationAuthorizer,private readonly policy:DefectPartsReceiptPolicy){}
  async read(raw:DefectOrganizationRequest,rawSheetId:string,rawRevision:number,rawFilter:unknown){
    if(raw.actor.status!=='active')throw forbidden();
    const req={...raw,actor:{...raw.actor,id:uuid.parse(raw.actor.id)},organizationId:uuid.parse(raw.organizationId),
      vehicleId:uuid.parse(raw.vehicleId)};
    const sheetId=uuid.parse(rawSheetId),revision=rev.parse(rawRevision),f=filter.parse(rawFilter);
    return this.authorizer.withAccess(req,async(q,g)=>{
      if(!grantMatches(req,g))throw forbidden();
      const s:Scope=Object.freeze({actorId:g.actorId,ownerId:g.legacyOwnerId,organizationId:g.organizationId,
        vehicleId:g.vehicleId,sheetId,revision,membershipId:g.membershipId,vehicleScopeId:g.vehicleScopeId});
      if(await this.policy.authorize(q,s)!==true)throw forbidden();
      // Historical version, not latest: an old event can have committed
      // before a later revision. Do not select or return snapshot contents.
      const sheet=await q.one<{revision:number}>(`select r.revision from fleet_defect_sheets d
        join fleet_defect_sheet_revisions r on r.sheet_id=d.id and r.owner_id=d.owner_id and r.vehicle_id=d.vehicle_id
        where d.organization_id=$1 and d.owner_id=$2 and d.vehicle_id=$3 and d.id=$4 and r.revision=$5`,values(s).slice(0,5));
      if(!sheet||sheet.revision!==revision)throw notFound();
      let rows:Row[];
      if('requestId' in f){
        rows=await q.query<Row>(`select ${columns} from fleet_defect_part_evidence e where ${where}
          and e.request_id=$7 limit 2`,[...values(s),f.requestId]);
        if(rows.length>1)throw conflict('invalid_receipt_history');
      }else{
        // Resolve cursor within identical scope, not a global event sequence.
        if(f.beforeEventId!==null&&!await q.one(`select e.id from fleet_defect_part_evidence e
          where ${where} and e.id=$7`,[...values(s),f.beforeEventId]))throw notFound();
        rows=await q.query<Row>(`select ${columns} from fleet_defect_part_evidence e where ${where}
          and ($7::uuid is null or e.sequence < (select a.sequence from fleet_defect_part_evidence a
            where a.organization_id=$1 and a.owner_id=$2 and a.vehicle_id=$3 and a.sheet_id=$4
              and a.revision=$5 and a.actor_id=$6 and a.id=$7))
          order by e.sequence desc limit $8`,[...values(s),f.beforeEventId,PAGE+1]);
        if(rows.length>PAGE+1)throw conflict('invalid_receipt_history');
      }
      const items=rows.slice(0,PAGE).map(r=>dto(r,s));
      if(new Set(items.map(i=>i.eventId)).size!==items.length||
        new Set(items.map(i=>i.requestId)).size!==items.length||
        ('requestId' in f&&items.some(i=>i.requestId!==f.requestId)))throw conflict('invalid_receipt_history');
      if(!grantMatches(req,g)||g.legacyOwnerId!==s.ownerId||g.membershipId!==s.membershipId||
        g.vehicleScopeId!==s.vehicleScopeId||await this.policy.authorize(q,s)!==true)throw forbidden();
      return {sheetId,revision,items,nextBeforeEventId:rows.length>PAGE?items[PAGE-1].eventId:null,
        // Missing receipt is an observation, NEVER proof of failed commit.
        observation:items.length?'observed' as const:'not_observed' as const};
    });
  }
}
