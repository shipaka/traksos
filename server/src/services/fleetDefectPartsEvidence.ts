import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Queryable } from '../db/index.ts';
import { forbidden, conflict, notFound } from '../http/router.ts';
import { projectDefectParts, type DefectPartReview, type DefectPartSelection } from '../domain/fleetDefectPartsProjection.ts';
import type { DefectSheetRevision } from '../domain/fleetDefectSheet.ts';
import type { DefectPartsReadPolicy } from './fleetDefectPartsRead.ts';

type Scope = Parameters<DefectPartsReadPolicy['reviews']>[1];
const uuid = z.string().uuid().transform(v => v.toLowerCase());
const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const selection = z.object({ lineId:id, defectId:id, catalogPartId:id,
  article:z.string().trim().min(1).max(160), quantity:z.number().int().min(1).max(10000) }).strict();
const command = z.object({ requestId:uuid, previousId:uuid.nullable(), intentId:uuid, selection }).strict();
type Command = z.output<typeof command>;
type Review = DefectPartReview | null;
type Row = { id:string; previous_id:string|null; request_hash:string; selection:DefectPartSelection; review:Review };
type Receipt = { eventId:string; replayed:boolean };
const digest = (v:unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const params = (s:Scope) => [s.organizationId,s.ownerId,s.vehicleId,s.sheetId,s.revision];
const same = (a:DefectPartSelection,b:DefectPartSelection) =>
  a.lineId===b.lineId && a.defectId===b.defectId && a.catalogPartId===b.catalogPartId &&
  a.article===b.article && a.quantity===b.quantity;

// Caller must hold canonical #345 org/vehicle/membership/session and sheet
// locks for the complete transaction, including all evidence providers.
// No network or other external side effects inside retryable Db.tx.
export interface DefectPartsEvidencePolicy {
  authorize(q:Queryable,s:Scope,mode:'read'|'append'):Promise<boolean>;
  // Opaque independently issued intent; resolver verifies exact actor, scope,
  // command, current catalog applicability and reviewer authority. A null
  // review is an explicitly approved withdrawal, never inferred from failure.
  resolve(q:Queryable,s:Scope,c:Readonly<Command>):Promise<{ approved:true; review:Review }>;
  // A false result means evidence no longer valid. Provider errors propagate.
  revalidate(q:Queryable,s:Scope,review:DefectPartReview):Promise<boolean>;
}
async function current(q:Queryable,s:Scope):Promise<DefectSheetRevision>{
  const row=await q.one<{revision:number;snapshot:DefectSheetRevision}>(
    `select r.revision,r.snapshot from fleet_defect_sheets d join fleet_defect_sheet_revisions r
     on r.sheet_id=d.id and r.owner_id=d.owner_id and r.vehicle_id=d.vehicle_id
     where d.organization_id=$1 and d.owner_id=$2 and d.vehicle_id=$3 and d.id=$4
     order by r.revision desc limit 1`,params(s).slice(0,4));
  if(!row)throw notFound();
  if(row.revision!==s.revision)throw conflict('revision_conflict');
  return structuredClone(row.snapshot);
}
function domainScope(s:Scope){
  return {actorId:s.actorId,ownerId:s.ownerId,vehicleId:s.vehicleId,sheetId:s.sheetId,
    revision:s.revision,canPlan:true as const};
}
function verify(sheet:DefectSheetRevision,s:Scope,item:DefectPartSelection,review:Review){
  projectDefectParts(sheet,domainScope(s),[item],review===null?[]:[review]);
}
async function head(q:Queryable,s:Scope,line:string):Promise<Row|null>{
  return q.one<Row>(`select id,previous_id,request_hash,selection,review from fleet_defect_part_evidence
    where organization_id=$1 and owner_id=$2 and vehicle_id=$3 and sheet_id=$4 and revision=$5 and line_id=$6
    order by sequence desc limit 1`,[...params(s),line]);
}
export class FleetDefectPartsEvidence {
  constructor(private readonly policy:DefectPartsEvidencePolicy){}
  async append(q:Queryable,s:Scope,raw:unknown):Promise<Receipt>{
    const c=command.parse(raw);
    if(await this.policy.authorize(q,s,'append')!==true)throw forbidden();
    const sheet=await current(q,s); verify(sheet,s,c.selection,null);
    const hash=digest(c);
    // Historical replay confirms the exact original append only, not current
    // compatibility or purchase permission.
    const replay=await q.one<Row>(`select id,previous_id,request_hash,selection,review from fleet_defect_part_evidence
      where organization_id=$1 and owner_id=$2 and vehicle_id=$3 and sheet_id=$4 and revision=$5
        and actor_id=$6 and request_id=$7`,[...params(s),s.actorId,c.requestId]);
    if(replay){
      if(replay.request_hash!==hash)throw conflict('request_reused');
      if(await this.policy.authorize(q,s,'append')!==true)throw forbidden();
      return {eventId:uuid.parse(replay.id),replayed:true};
    }
    const before=await head(q,s,c.selection.lineId);
    if((before?.id??null)!==c.previousId)throw conflict('evidence_changed');
    const approval=await this.policy.resolve(q,s,structuredClone(c));
    if(approval?.approved!==true || approval.review===undefined)throw forbidden();
    const review=structuredClone(approval.review);
    verify(sheet,s,c.selection,review);
    if(review!==null && await this.policy.revalidate(q,s,structuredClone(review))!==true)throw forbidden();
    const final=await current(q,s);
    if(JSON.stringify(final)!==JSON.stringify(sheet))throw conflict('revision_conflict');
    if(await this.policy.authorize(q,s,'append')!==true)throw forbidden();
    const eventId=randomUUID();
    const row=await q.one<{id:string}>(`insert into fleet_defect_part_evidence
      (id,organization_id,owner_id,vehicle_id,sheet_id,revision,line_id,actor_id,request_id,request_hash,previous_id,intent_id,selection,review)
      select $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14::jsonb
      from fleet_defect_part_review_intents i
      where i.id=$12 and i.organization_id=$2 and i.owner_id=$3 and i.vehicle_id=$4
        and i.sheet_id=$5 and i.revision=$6 and i.actor_id=$8 and i.request_id=$9
        and i.membership_id=$15 and i.vehicle_scope_id=$16
        and i.expires_at>clock_timestamp()
        and i.approval->'review'=coalesce($14::jsonb,'null'::jsonb)
        and i.action=case when $14::jsonb is null then 'withdraw' else 'review' end
        and not exists(select 1 from fleet_defect_part_evidence used where used.intent_id=i.id)
        and (select h.id from fleet_defect_part_evidence h
          where h.organization_id=$2 and h.owner_id=$3 and h.vehicle_id=$4 and h.sheet_id=$5
            and h.revision=$6 and h.line_id=$7 order by h.sequence desc limit 1)
          is not distinct from $11::uuid
      on conflict do nothing returning id`,
      [eventId,...params(s),c.selection.lineId,s.actorId,c.requestId,hash,c.previousId,c.intentId,
        c.selection,review,s.membershipId,s.vehicleScopeId]);
    // No ambiguous success: a collision, expiry or stale predecessor returns
    // a conflict. The caller retains the original request key for exact replay.
    if(!row)throw conflict('evidence_write_conflict','Подтверждение изменилось или истекло');
    if(row.id!==eventId)throw new Error('evidence_insert_unconfirmed');
    if(await this.policy.authorize(q,s,'append')!==true)throw forbidden();
    return {eventId,replayed:false};
  }
  async reviews(q:Queryable,s:Scope,raw:readonly DefectPartSelection[]){
    if(await this.policy.authorize(q,s,'read')!==true)throw forbidden();
    const items=z.array(selection).max(200).parse(raw);
    const sheet=await current(q,s);
    projectDefectParts(sheet,domainScope(s),items,[]);
    const rows=await q.query<Row>(`select distinct on(line_id) id,previous_id,request_hash,selection,review
      from fleet_defect_part_evidence where organization_id=$1 and owner_id=$2 and vehicle_id=$3
      and sheet_id=$4 and revision=$5 and line_id=any($6::text[])
      order by line_id,sequence desc`,[...params(s),items.map(i=>i.lineId)]);
    if(rows.length>items.length)throw forbidden();
    const seen=new Set<string>(), reviews:DefectPartReview[]=[], keys:unknown[]=[];
    for(const row of rows){
      const stored=selection.parse(row.selection);
      const item=items.find(i=>i.lineId===stored.lineId);
      if(!item||seen.has(stored.lineId))throw forbidden();
      seen.add(stored.lineId);
      const eventId=uuid.parse(row.id);
      // A newer selection or withdrawal invalidates prior evidence. Never
      // walk backward to find a compatible historical row.
      let valid=false;
      if(same(item,stored)&&row.review!==null){
        verify(sheet,s,item,row.review);
        valid=await this.policy.revalidate(q,s,structuredClone(row.review))===true;
        if(valid)reviews.push(structuredClone(row.review));
      }
      keys.push([stored.lineId,eventId,valid]);
    }
    if(await this.policy.authorize(q,s,'read')!==true)throw forbidden();
    return {version:digest(keys.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))),reviews};
  }
}
