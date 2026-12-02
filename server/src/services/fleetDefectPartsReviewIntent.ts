import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import {forbidden,conflict} from '../http/router.ts';
import type {DefectPartsEvidencePolicy} from './fleetDefectPartsEvidence.ts';
import type {DefectPartReview} from '../domain/fleetDefectPartsProjection.ts';

type Scope=Parameters<DefectPartsEvidencePolicy['resolve']>[1];
type Command=Parameters<DefectPartsEvidencePolicy['resolve']>[2];
const uuid=z.string().uuid().refine(v=>v===v.toLowerCase());
const id=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const selection=z.object({lineId:id,defectId:id,catalogPartId:id,article:z.string().trim().min(1).max(160),
  quantity:z.number().int().min(1).max(10000)}).strict();
const request=z.object({requestId:uuid,previousId:uuid.nullable(),selection,
  action:z.enum(['review','withdraw'])}).strict();
type Request=z.output<typeof request>;
const review=selection.extend({ownerId:id,vehicleId:id,sheetId:id,revision:z.number().int().min(1).max(10000),
  compatibility:z.enum(['compatible','incompatible','unknown']),compatibilityEvidenceId:id,
  mechanicConfirmation:z.object({actorId:id,evidenceId:id}).strict().nullable()}).strict();
const approval=z.object({approved:z.literal(true),version:z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),
  review:review.nullable()}).strict();
const row=z.object({id:uuid,command_hash:z.string().regex(/^[a-f0-9]{64}$/),
  action:z.enum(['review','withdraw']),approval:approval}).strict();
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const keys=(s:Scope)=>[s.organizationId,s.ownerId,s.vehicleId,s.sheetId,s.revision,s.actorId,s.membershipId,s.vehicleScopeId];
const commandHash=(s:Scope,sessionHash:string,c:Omit<Request,'action'>,action:Request['action'])=>
  hash(['defect-parts-intent-v1',keys(s),sessionHash,c.requestId,c.previousId,selection.parse(c.selection),action]);
function checked(s:Scope,c:Request,raw:unknown){
  const a=approval.safeParse(raw);
  if(!a.success||(c.action==='withdraw')!==(a.data.review===null))throw forbidden();
  const r=a.data.review;
  if(r&&(r.ownerId!==s.ownerId||r.vehicleId!==s.vehicleId||r.sheetId!==s.sheetId||r.revision!==s.revision||
    r.lineId!==c.selection.lineId||r.defectId!==c.selection.defectId||r.catalogPartId!==c.selection.catalogPartId||
    r.article!==c.selection.article||r.quantity!==c.selection.quantity))throw forbidden();
  return a.data;
}
// These trusted providers independently verify catalog applicability, mechanic
// evidence/authority and withdrawal authority, all on the canonical locked tx.
// No client-supplied approval, version, reviewer, expiry or intent ID is accepted.
export interface DefectPartsIntentAuthority{
  authorize(q:Queryable,s:Scope,sessionHash:string,mode:'read'|'append'):Promise<boolean>;
  approve(q:Queryable,s:Scope,sessionHash:string,c:Readonly<Request>):Promise<unknown>;
  revalidate(q:Queryable,s:Scope,review:DefectPartReview):Promise<boolean>;
}
export class FleetDefectPartsReviewIntent{
  constructor(private readonly authority:DefectPartsIntentAuthority){}
  private async allowed(q:Queryable,s:Scope,h:string,mode:'read'|'append'){
    return /^[a-f0-9]{64}$/.test(h)&&await this.authority.authorize(q,s,h,mode)===true;
  }
  async issue(q:Queryable,s:Scope,sessionHash:string,raw:unknown){
    const c=request.parse(raw);
    if(!await this.allowed(q,s,sessionHash,'append'))throw forbidden();
    const a=checked(s,c,await this.authority.approve(q,s,sessionHash,structuredClone(c)));
    if(a.review!==null&&await this.authority.revalidate(q,s,structuredClone(a.review))!==true)throw forbidden();
    if(!await this.allowed(q,s,sessionHash,'append'))throw forbidden();
    const intentId=randomUUID(),commandDigest=commandHash(s,sessionHash,c,c.action);
    const result=await q.one<{id:string}>(`insert into fleet_defect_part_review_intents
      (id,organization_id,owner_id,vehicle_id,sheet_id,revision,actor_id,membership_id,vehicle_scope_id,
       session_hash,request_id,command_hash,action,approval,created_at,expires_at)
      select $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,stamp.at,stamp.at+interval '5 minutes'
      from (select clock_timestamp() as at) stamp
      on conflict (organization_id,owner_id,vehicle_id,sheet_id,revision,actor_id,request_id)
      do nothing returning id`,[intentId,...keys(s),sessionHash,c.requestId,commandDigest,c.action,a]);
    if(result!==null&&result.id!==intentId)throw new Error('intent_insert_unconfirmed');
    if(!await this.allowed(q,s,sessionHash,'append'))throw forbidden();
    // A separate statement observes a committed conflicting row under READ
    // COMMITTED. No new expiry or approval is written during an exact retry.
    const existing=row.safeParse(await q.one(`select i.id,i.command_hash,i.action,i.approval
      from fleet_defect_part_review_intents i
      where i.organization_id=$1 and i.owner_id=$2 and i.vehicle_id=$3 and i.sheet_id=$4
        and i.revision=$5 and i.actor_id=$6 and i.membership_id=$7 and i.vehicle_scope_id=$8
        and i.session_hash=$9 and i.request_id=$10 and i.expires_at>clock_timestamp()
        and not exists(select 1 from fleet_defect_part_evidence e where e.intent_id=i.id)
      for share of i`,[...keys(s),sessionHash,c.requestId]));
    if(!existing.success||existing.data.command_hash!==commandDigest||existing.data.action!==c.action||
      hash(checked(s,c,existing.data.approval))!==hash(a)||
      result!==null&&existing.data.id!==intentId)
      throw conflict('intent_request_conflict','Разрешение недоступно; проверьте историю операции');
    if(!await this.allowed(q,s,sessionHash,'append'))throw forbidden();
    return {intentId:existing.data.id,requestId:c.requestId};
  }
  private async resolve(q:Queryable,s:Scope,h:string,c:Command):Promise<{approved:true;review:DefectPartReview|null}>{
    if(!await this.allowed(q,s,h,'append'))throw forbidden();
    const intentId=uuid.parse(c.intentId);
    const raw=await q.one(`select i.id,i.command_hash,i.action,i.approval from fleet_defect_part_review_intents i
      where i.id=$1 and i.organization_id=$2 and i.owner_id=$3 and i.vehicle_id=$4 and i.sheet_id=$5
        and i.revision=$6 and i.actor_id=$7 and i.membership_id=$8 and i.vehicle_scope_id=$9
        and i.session_hash=$10 and i.request_id=$11 and i.expires_at>clock_timestamp()
        and not exists(select 1 from fleet_defect_part_evidence e where e.intent_id=i.id)
      for share of i`,[intentId,...keys(s),h,c.requestId]);
    const v=row.safeParse(raw);
    if(!v.success||v.data.id!==intentId||v.data.command_hash!==commandHash(s,h,c,v.data.action))throw forbidden();
    const req=request.parse({requestId:c.requestId,previousId:c.previousId,selection:c.selection,action:v.data.action});
    const stored=checked(s,req,v.data.approval);
    const live=checked(s,req,await this.authority.approve(q,s,h,structuredClone(req)));
    if(hash(stored)!==hash(live))throw forbidden();
    if(live.review!==null&&await this.authority.revalidate(q,s,structuredClone(live.review))!==true)throw forbidden();
    if(!await this.allowed(q,s,h,'append'))throw forbidden();
    // Fresh wall-clock expiry after potentially slow proof resolution.
    const expiry=await q.one<{id:string}>(`select id from fleet_defect_part_review_intents
      where id=$1 and expires_at>clock_timestamp()`,[intentId]);
    if(expiry?.id!==intentId)throw forbidden();
    return {approved:true,review:structuredClone(live.review)};
  }
  evidence(s:Scope,bearer:string):DefectPartsEvidencePolicy{
    const h=/^[A-Za-z0-9_-]{20,256}$/.test(bearer)?createHash('sha256').update(bearer,'utf8').digest('hex'):'';
    const expected=hash(keys(s)),match=(v:Scope)=>hash(keys(v))===expected;
    return {
      authorize:async(q,v,mode)=>match(v)&&await this.allowed(q,v,h,mode),
      resolve:async(q,v,c)=>{if(!match(v))throw forbidden();return this.resolve(q,v,h,c);},
      revalidate:async(q,v,r)=>match(v)&&await this.authority.revalidate(q,v,structuredClone(r))===true,
    };
  }
}
