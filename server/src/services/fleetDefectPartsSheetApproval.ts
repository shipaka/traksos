import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import {projectDefectParts,type DefectPartSelection,type DefectPartReview} from '../domain/fleetDefectPartsProjection.ts';
import type {DefectSheetRevision} from '../domain/fleetDefectSheet.ts';
import type {DefectPartsIntentAuthority} from './fleetDefectPartsReviewIntent.ts';

type Scope=Parameters<DefectPartsIntentAuthority['approve']>[1];
type Request=Parameters<DefectPartsIntentAuthority['approve']>[3];
const uuid=z.string().uuid().refine(v=>v===v.toLowerCase());
const id=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const instant=z.string().datetime({offset:true});
const description=z.string().trim().min(1).max(2000);
const selection=z.object({lineId:id,defectId:id,catalogPartId:id,
  article:z.string().trim().min(1).max(160),quantity:z.number().int().min(1).max(10000)}).strict();
const review=selection.extend({ownerId:id,vehicleId:id,sheetId:id,revision:z.number().int().min(1).max(10000),
  compatibility:z.enum(['compatible','incompatible','unknown']),compatibilityEvidenceId:id,
  mechanicConfirmation:z.object({actorId:id,evidenceId:id}).strict().nullable()}).strict();
const approval=z.object({approved:z.literal(true),version:z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),
  review:review.nullable()}).strict();
const sheet=z.object({sheetId:uuid,ownerId:uuid,vehicleId:uuid,revision:z.number().int().min(2).max(10000),
  previousRevision:z.number().int().min(1),status:z.literal('confirmed'),
  observation:z.object({observedAt:instant,odometerKm:z.number().int().min(0).max(100000000).optional(),
    outcome:z.literal('defects_recorded'),note:description.optional(),
    defects:z.array(z.object({id,component:z.string().trim().min(1).max(160),description,
      recommendedWork:description.optional(),photoIds:z.array(id).max(10)}).strict()).min(1).max(100)}).strict(),
  observedBy:uuid,changedBy:uuid,changedAt:instant,confirmation:z.object({by:uuid,at:instant,note:description}).strict()}).strict();
const stored=z.object({revision:z.number().int(),snapshot_text:z.string().max(262144).nullable()}).strict();
const head=z.object({id:uuid,selection,has_review:z.boolean()}).strict();
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const keys=(s:Scope)=>[s.organizationId,s.ownerId,s.vehicleId,s.sheetId,s.revision];
const domain=(s:Scope)=>({actorId:s.actorId,ownerId:s.ownerId,vehicleId:s.vehicleId,sheetId:s.sheetId,
  revision:s.revision,canPlan:true as const});
async function current(q:Queryable,s:Scope){
  const raw=stored.safeParse(await q.one(`select r.revision,
    case when octet_length(r.snapshot::text)<=262144 then r.snapshot::text else null end as snapshot_text
    from fleet_defect_sheets d join fleet_defect_sheet_revisions r
      on r.sheet_id=d.id and r.owner_id=d.owner_id and r.vehicle_id=d.vehicle_id
    where d.organization_id=$1 and d.owner_id=$2 and d.vehicle_id=$3 and d.id=$4
    order by r.revision desc limit 1`,keys(s).slice(0,4)));
  if(!raw.success||raw.data.revision!==s.revision||raw.data.snapshot_text===null||
    Buffer.byteLength(raw.data.snapshot_text,'utf8')>262144)return null;
  let json:unknown;try{json=JSON.parse(raw.data.snapshot_text);}catch{return null;}
  const v=sheet.safeParse(json);
  if(!v.success||v.data.sheetId!==s.sheetId||v.data.ownerId!==s.ownerId||
    v.data.vehicleId!==s.vehicleId||v.data.revision!==s.revision||
    v.data.previousRevision!==s.revision-1||v.data.confirmation.by!==v.data.changedBy||
    Date.parse(v.data.confirmation.at)!==Date.parse(v.data.changedAt)||
    Date.parse(v.data.observation.observedAt)>Date.parse(v.data.changedAt)||
    v.data.observation.defects.some(d=>new Set(d.photoIds).size!==d.photoIds.length))return null;
  return {sheet:v.data as DefectSheetRevision,digest:hash(raw.data.snapshot_text)};
}
function valid(s:Scope,snapshot:DefectSheetRevision,item:DefectPartSelection,proof:DefectPartReview|null){
  try{projectDefectParts(snapshot,domain(s),[item],proof?[proof]:[]);return true;}catch{return false;}
}
async function source(q:Queryable,s:Scope,c:Request){
  const item=selection.safeParse(c.selection);
  if(!item.success||!uuid.safeParse(c.requestId).success||
    (c.previousId!==null&&!uuid.safeParse(c.previousId).success)||!['review','withdraw'].includes(c.action))return null;
  const before=await current(q,s);
  if(!before||!valid(s,before.sheet,item.data,null))return null;
  const raw=await q.one(`select id,selection,review is not null as has_review from fleet_defect_part_evidence
    where organization_id=$1 and owner_id=$2 and vehicle_id=$3 and sheet_id=$4 and revision=$5 and line_id=$6
    order by sequence desc limit 1`,[...keys(s),item.data.lineId]);
  const parsed=raw===null?null:head.safeParse(raw);
  if(parsed!==null&&!parsed.success)return null;
  const h=parsed?.success?parsed.data:null;
  if((h?.id??null)!==c.previousId||h&&h.selection.lineId!==item.data.lineId)return null;
  // Withdrawal is an explicit action on the exact latest reviewed selection.
  // Never treat failure, a different article or an absent row as withdrawal.
  if(c.action==='withdraw'&&(!h?.has_review||hash(h.selection)!==hash(item.data)))return null;
  return {sheet:before.sheet,digest:hash([before.digest,h])};
}

// Actual P9-04/C source validation. The independent provider is still
// mandatory for real catalog, reviewer authority and explicit withdrawal.
// All reads are inside the existing canonical locked transaction.
export class FleetDefectPartsSheetApproval implements DefectPartsIntentAuthority{
  constructor(private readonly independent:DefectPartsIntentAuthority){}
  authorize(q:Queryable,s:Scope,h:string,mode:'read'|'append'){
    if(!/^[a-f0-9]{64}$/.test(h))return Promise.resolve(false);
    return this.independent.authorize(q,s,h,mode);
  }
  async approve(q:Queryable,s:Scope,h:string,c:Request){
    if(await this.authorize(q,s,h,'append')!==true)return null;
    const before=await source(q,s,c);if(!before)return null;
    const a=approval.safeParse(await this.independent.approve(q,s,h,structuredClone(c)));
    if(!a.success||(c.action==='withdraw')!==(a.data.review===null)||
      !valid(s,before.sheet,c.selection,a.data.review))return null;
    if(a.data.review!==null&&await this.independent.revalidate(q,s,structuredClone(a.data.review))!==true)return null;
    const after=await source(q,s,c);
    if(!after||after.digest!==before.digest||await this.authorize(q,s,h,'append')!==true)return null;
    return {approved:true as const,version:hash(['sheet-approval-v1',keys(s),before.digest,a.data.version]),
      review:a.data.review};
  }
  async revalidate(q:Queryable,s:Scope,r:DefectPartReview){
    const checked=review.safeParse(r);
    if(!checked.success)return false;
    const {lineId,defectId,catalogPartId,article,quantity}=checked.data;
    const item={lineId,defectId,catalogPartId,article,quantity};
    const before=await current(q,s);
    if(!before||!valid(s,before.sheet,item,checked.data)||
      await this.independent.revalidate(q,s,structuredClone(checked.data))!==true)return false;
    const after=await current(q,s);
    return !!after&&after.digest===before.digest;
  }
}
