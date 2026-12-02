import {z} from 'zod';
import {lockFleetDemandMutation} from './fleetDemandMutationGate.ts';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';

const id=z.string().uuid().transform(v=>v.toLowerCase());
const note=z.string().trim().min(1).max(2000);
const short=z.string().trim().min(1).max(160);
const scopeSchema=z.object({organizationId:id,vehicleId:id,sheetId:id}).strict();
export type SheetScope=z.infer<typeof scopeSchema>;
const part=z.object({lineId:id,defectId:id,assembly:short,partNumber:short.nullable(),
  quantity:z.number().int().min(1).max(1000),compatibility:z.discriminatedUnion('status',[
    z.object({status:z.literal('unverified')}).strict(),
    z.object({status:z.literal('verified'),basis:note}).strict(),
  ])}).strict();
const item=z.object({defectId:id,recommendedWork:note,photoIds:z.array(id).max(24)}).strict();
export const sheetContent=z.object({inspectionAtMs:z.number().int().safe().nonnegative(),
  defects:z.array(item).min(1).max(50),parts:z.array(part).max(100)}).strict().superRefine((v,ctx)=>{
  const defectIds=new Set(v.defects.map(d=>d.defectId));
  if(defectIds.size!==v.defects.length)ctx.addIssue({code:'custom',message:'duplicate_defect',path:['defects']});
  if(new Set(v.parts.map(p=>p.lineId)).size!==v.parts.length)ctx.addIssue({code:'custom',message:'duplicate_part_line',path:['parts']});
  for(const [i,d] of v.defects.entries())if(new Set(d.photoIds).size!==d.photoIds.length)
    ctx.addIssue({code:'custom',message:'duplicate_photo',path:['defects',i,'photoIds']});
  for(const [i,p] of v.parts.entries()){
    if(!defectIds.has(p.defectId))ctx.addIssue({code:'custom',message:'part_without_defect',path:['parts',i,'defectId']});
    if(p.compatibility.status==='verified'&&!p.partNumber)
      ctx.addIssue({code:'custom',message:'verified_part_requires_number',path:['parts',i,'partNumber']});
  }
});
export type SheetContent=z.infer<typeof sheetContent>;
const command=z.object({revisionId:id,expectedVersion:z.number().int().min(0).max(100),
  state:z.enum(['draft','confirmed']),content:sheetContent,confirmationNote:note.nullable()}).strict();
type Command=z.infer<typeof command>;
type Revision={revision:number;revision_id:string;author_id:string;recorded_at_ms:string|number;
  state:'draft'|'confirmed';content:unknown;confirmation_note:string|null};

// No default permissions. An integration must acquire #345 organization,
// vehicle and account locks before returning. Confirmation is separate from
// general editing. Part verification must establish actual compatibility,
// not merely accept the client's basis text. All checks use the same q.
export interface InspectionSheetAuthorization{
  read(q:Queryable,actor:AuthUser,s:SheetScope):Promise<void>;
  edit(q:Queryable,actor:AuthUser,s:SheetScope):Promise<void>;
  confirm(q:Queryable,actor:AuthUser,s:SheetScope,content:SheetContent):Promise<void>;
  verifyPart(q:Queryable,actor:AuthUser,s:SheetScope,part:SheetContent['parts'][number]):Promise<void>;
}
export function validateSheetCommand(input:unknown,now:number):Command{
  const c=command.safeParse(input);
  if(!c.success||!Number.isSafeInteger(now)||c.data.content.inspectionAtMs>now)
    throw bad('invalid_inspection_sheet');
  if((c.data.state==='confirmed')!==!!c.data.confirmationNote)throw bad('confirmation_note_required');
  return c.data;
}
const args=(s:SheetScope)=>[s.organizationId,s.vehicleId,s.sheetId];
const visible=(r:Revision)=>{
  const parsed=sheetContent.safeParse(r.content),at=Number(r.recorded_at_ms);
  if(!parsed.success||!Number.isSafeInteger(at)||at<0||!Number.isInteger(r.revision)||r.revision<1||
    !id.safeParse(r.revision_id).success||!id.safeParse(r.author_id).success||
    !['draft','confirmed'].includes(r.state)||(r.state==='confirmed')!==!!r.confirmation_note)
    throw conflict('inspection_history_invalid');
  return {version:r.revision,revisionId:r.revision_id,authorId:r.author_id,recordedAtMs:at,state:r.state,
    content:parsed.data,confirmationNote:r.confirmation_note,roadworthiness:'not_assessed' as const,
    purchaseCreated:false as const};
};
export class FleetInspectionSheet{
  constructor(private readonly db:Db,private readonly acl?:InspectionSheetAuthorization,private readonly clock:()=>number=Date.now){}
  private guard(actor:AuthUser,input:unknown){
    if(!this.acl||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const s=scopeSchema.safeParse(input);if(!s.success)throw bad('invalid_inspection_scope');
    return {acl:this.acl,s:s.data};
  }
  private async stream(q:Queryable,s:SheetScope,write:boolean){
    if(!await q.one(`select sheet_id from fleet_inspection_sheets where organization_id=$1 and vehicle_id=$2 and sheet_id=$3 for ${write?'update':'share'}`,args(s)))
      throw notFound('Ведомость не найдена');
  }
  private async revision(q:Queryable,s:SheetScope,version?:number){
    return q.one<Revision>(`select revision,revision_id,author_id,recorded_at_ms,state,content,confirmation_note
      from fleet_inspection_sheet_revisions where organization_id=$1 and vehicle_id=$2 and sheet_id=$3
      and ($4::int is null or revision=$4) order by revision desc limit 1`,[...args(s),version??null]);
  }
  // Existing defect IDs remain the sole source of defect status. This sheet
  // stores inspection recommendations and photo references, not a second registry.
  private async references(q:Queryable,s:SheetScope,content:SheetContent){
    // Deterministic order keeps locks consistent for overlapping reports.
    for(const d of [...content.defects].sort((a,b)=>a.defectId.localeCompare(b.defectId))){
      const scope=[s.organizationId,s.vehicleId,d.defectId];
      if(!await q.one('select defect_id from fleet_defects where organization_id=$1 and vehicle_id=$2 and defect_id=$3 for share',scope))
        throw notFound('Неисправность не найдена в данном ТС');
      if(d.photoIds.length){
        const photos=await q.query<{id:string}>(`select id from fleet_defect_photos
          where organization_id=$1 and vehicle_id=$2 and defect_id=$3 and id=any($4::uuid[])
          and purpose='inspection' order by id for share`,[...scope,d.photoIds]);
        if(photos.length!==d.photoIds.length||d.photoIds.some(id=>!photos.some(p=>p.id===id)))
          throw notFound('Фото осмотра не найдено у данного дефекта');
      }
    }
  }
  async read(actor:AuthUser,input:unknown,version?:number){
    const {acl,s}=this.guard(actor,input);
    if(version!==undefined&&(!Number.isInteger(version)||version<1||version>100))throw bad('invalid_revision');
    return this.db.tx(async q=>{
      await acl.read(q,actor,s);await this.stream(q,s,false);
      const row=await this.revision(q,s,version);
      if(!row)throw notFound('Версия ведомости не найдена');
      return {scope:s,sheet:visible(row)};
    });
  }
  async save(actor:AuthUser,input:unknown,raw:unknown){
    const {acl,s}=this.guard(actor,input),now=this.clock(),c=validateSheetCommand(raw,now);
    return this.db.tx(async q=>{
      await lockFleetDemandMutation(q,s.organizationId);
      await acl.read(q,actor,s);await acl.edit(q,actor,s);
      if(c.state==='confirmed')await acl.confirm(q,actor,s,c.content);
      for(const p of c.content.parts)if(p.compatibility.status==='verified')await acl.verifyPart(q,actor,s,p);
      if(c.expectedVersion===0)await q.query(`insert into fleet_inspection_sheets(organization_id,vehicle_id,sheet_id)
        values($1,$2,$3) on conflict do nothing`,args(s));
      await this.stream(q,s,true);
      const old=await q.one<Revision>(`select revision,revision_id,author_id,recorded_at_ms,state,content,confirmation_note
        from fleet_inspection_sheet_revisions where organization_id=$1 and vehicle_id=$2 and sheet_id=$3 and revision_id=$4`,[...args(s),c.revisionId]);
      if(old){
        const v=visible(old);
        if(v.authorId!==actor.id.toLowerCase()||v.state!==c.state||v.version!==c.expectedVersion+1||
          v.confirmationNote!==c.confirmationNote||JSON.stringify(v.content)!==JSON.stringify(c.content))
          throw conflict('inspection_revision_id_reused');
        return {scope:s,sheet:v,replayed:true};
      }
      const latest=await this.revision(q,s);
      if((latest?.revision??0)!==c.expectedVersion)throw conflict('inspection_version_changed');
      if(c.expectedVersion>=100)throw conflict('inspection_revision_limit');
      await this.references(q,s,c.content);
      const saved=await q.one<Revision>(`insert into fleet_inspection_sheet_revisions
        (organization_id,vehicle_id,sheet_id,revision,revision_id,author_id,recorded_at_ms,state,content,confirmation_note)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)
        returning revision,revision_id,author_id,recorded_at_ms,state,content,confirmation_note`,
        [...args(s),c.expectedVersion+1,c.revisionId,actor.id.toLowerCase(),now,c.state,JSON.stringify(c.content),c.confirmationNote]);
      if(!saved)throw conflict('inspection_not_saved');
      return {scope:s,sheet:visible(saved),replayed:false};
    });
  }
}
