import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { bad, conflict, forbidden, notFound, parse, type Router, type AuthedCtx } from '../http/router.ts';

export const reviewStatus=z.enum(['NEW','IN_REVIEW','VERIFIED','RELEASED','REJECTED']);
export type ReviewStatus=z.infer<typeof reviewStatus>;
type GroupKey=Record<string,unknown>;
export const reviewDecision=z.object({
  group:z.record(z.unknown()),revision:z.number().int().min(0).max(2147483646),
  status:reviewStatus,evidence:z.string().trim().max(800),
  commitSha:z.string().regex(/^(?:[0-9a-f]{40})?$/),
  releaseCode:z.number().int().min(1).max(2147483647).nullable()
}).strict().superRefine((v,ctx)=>{
  if((v.status==='VERIFIED'||v.status==='RELEASED')&&(!v.evidence||!v.commitSha))
    ctx.addIssue({code:z.ZodIssueCode.custom,message:'Evidence and commit required'});
  if(v.status==='RELEASED'?v.releaseCode===null:v.releaseCode!==null)
    ctx.addIssue({code:z.ZodIssueCode.custom,message:'Release version only for RELEASED'});
  if(v.status==='REJECTED'&&!v.evidence)
    ctx.addIssue({code:z.ZodIssueCode.custom,message:'Reason required'});
});
export function canTransition(from:ReviewStatus,to:ReviewStatus){
  const next:Record<ReviewStatus,ReviewStatus[]>={
    NEW:['IN_REVIEW','REJECTED'],
    IN_REVIEW:['NEW','VERIFIED','REJECTED'],
    VERIFIED:['IN_REVIEW','RELEASED'],
    RELEASED:['IN_REVIEW'],
    REJECTED:['IN_REVIEW']
  };
  return next[from].includes(to);
}
// The group key must match the validated observation schema exactly; no client-supplied SQL.
export function groupFromEvent(event:Record<string,unknown>):GroupKey{
  const {id,occurrences,apkVersion,...group}=event;
  return group;
}
export const groupFilters=z.object({
  status:reviewStatus.or(z.literal('ALL')).default('ALL'),
  vehicle:z.enum(['ALL','TRUCK','TRAILER']).default('ALL'),
  reason:z.enum(['ALL','UNKNOWN_CODE','MEMORY_UNAVAILABLE','UNKNOWN_ECU','NO_DICTIONARY','INVALID_CAPTURE','NO_OBSERVATION']).default('ALL'),
  search:z.string().trim().max(80).refine(v=>!/[\u0000-\u001f\u007f]/.test(v)).default(''),
  sort:z.enum(['RECENT','REPEATED','OLDEST']).default('RECENT'),
  page:z.coerce.number().int().min(0).max(10000).default(0)
}).strict();
const groupOrder={RECENT:'g.last_received desc,g.group_key',REPEATED:'g.occurrences::numeric desc,g.last_received desc,g.group_key',OLDEST:'g.first_received asc,g.group_key'} as const;
type Release={available:boolean,versionCode?:number};
export function registerMiniReview(r:Router,db:Db,validateEvent:(v:unknown)=>Record<string,unknown>,
    published:()=>Release,disabled:()=>boolean){
  const key=(value:unknown):GroupKey=>{
    const v=parse(z.record(z.unknown()),value);
    if(['id','occurrences','apkVersion'].some(k=>Object.hasOwn(v,k)))throw bad('mini_group');
    return groupFromEvent(validateEvent({...v,id:'12345678-1234-4234-8234-123456789abc',occurrences:1,apkVersion:1}));
  };
  r.get('/api/admin/mini-research/groups',['admin'],async(c:AuthedCtx)=>{
    const filters=parse(groupFilters,Object.fromEntries(c.query.entries()));
    const {status,vehicle,reason,search,sort,page}=filters;
    const scope=`($1='ALL' or g.group_key->>'vehicle'=$1)
      and ($2='ALL' or g.group_key->>'reason'=$2)
      and ($3='' or strpos(lower(concat_ws(' ',g.group_key->>'maker',g.group_key->>'part',g.group_key->>'token',g.group_key->>'hw',g.group_key->>'sw',g.group_key->>'format')),lower($3))>0)`;
    const params=[vehicle,reason,search];
    const totals=await db.query<{status:string,groups:string}>(`
       select coalesce(r.status,'NEW') as status,count(*)::text as groups
       from mini_research_groups g left join mini_research_reviews r on r.group_key=g.group_key
       where ${scope} group by coalesce(r.status,'NEW')`,params);
    const rows=await db.query(
      `select g.*,coalesce(r.status,'NEW') as status,coalesce(r.revision,0) as revision,
        coalesce(r.evidence,'') as evidence,coalesce(r.commit_sha,'') as commit_sha,r.release_code,r.updated_at
       from mini_research_groups g left join mini_research_reviews r on r.group_key=g.group_key
       where ${scope} and ($4='ALL' or coalesce(r.status,'NEW')=$4)
       order by ${groupOrder[sort]} limit 51 offset $5`,[...params,status,page*50]);
    return {items:rows.slice(0,50),more:rows.length>50,totals};
  });
  r.post('/api/admin/mini-research/review',['admin'],async(c:AuthedCtx)=>{
    if(disabled())throw forbidden('Mini research disabled in sandbox');
    const decision=parse(reviewDecision,c.body),group=key(decision.group),encoded=JSON.stringify(group);
    if(decision.status==='RELEASED'){
      const release=published();
      if(!release.available||release.versionCode!==decision.releaseCode)throw conflict('mini_release_not_published');
    }
    return db.tx(async(q)=>{
      const exists=await q.one('select 1 from mini_research_events where (payload - \'id\' - \'occurrences\' - \'apkVersion\')=$1::jsonb limit 1',[encoded]);
      if(!exists)throw notFound('Группа не найдена');
      const current=await q.one<{status:ReviewStatus,revision:number}>('select status,revision from mini_research_reviews where group_key=$1::jsonb for update',[encoded]);
      if((current?.revision??0)!==decision.revision)throw conflict('mini_review_changed');
      if(!canTransition(current?.status??'NEW',decision.status))throw conflict('mini_review_transition');
      const args=[encoded,decision.status,decision.evidence,decision.commitSha,decision.releaseCode,decision.revision+1];
      const saved=current?await q.one<{revision:number}>(`update mini_research_reviews set status=$2,evidence=$3,commit_sha=$4,release_code=$5,revision=$6,updated_at=now()
         where group_key=$1::jsonb and revision=$7 returning revision`,[...args,decision.revision]):
        await q.one<{revision:number}>(`insert into mini_research_reviews(group_key,status,evidence,commit_sha,release_code,revision)
          values($1::jsonb,$2,$3,$4,$5,$6) on conflict(group_key) do nothing returning revision`,args);
      if(!saved)throw conflict('mini_review_changed');
      await q.query('insert into mini_research_review_history(id,group_key,actor_id,revision,decision) values($1,$2::jsonb,$3,$4,$5::jsonb)',
        [randomUUID(),encoded,c.user.id,saved.revision,JSON.stringify({status:decision.status,evidence:decision.evidence,commitSha:decision.commitSha,releaseCode:decision.releaseCode})]);
      return {revision:saved.revision};
    });
  });
  r.post('/api/admin/mini-research/group-history',['admin'],async(c:AuthedCtx)=>{
    const request=parse(z.object({group:z.record(z.unknown()),before:z.number().int().min(1).max(2147483647).optional()}).strict(),c.body);
    const encoded=JSON.stringify(key(request.group));
    const rows=await db.query<{revision:number,decision:unknown,created_at:unknown}>(
      `select revision,decision,created_at from mini_research_review_history
       where group_key=$1::jsonb and ($2::integer is null or revision<$2)
       order by revision desc limit 51`,[encoded,request.before??null]);
    const items=rows.slice(0,50);
    return {items,next:rows.length>50?items[items.length-1]!.revision:null};
  });
  r.post('/api/admin/mini-research/group-export',['admin'],async(c:AuthedCtx)=>{
    const request=parse(z.object({group:z.record(z.unknown()),after:z.string().uuid().optional()}).strict(),c.body);
    const encoded=JSON.stringify(key(request.group));
    const rows=await db.query<{id:string,received_at:unknown,payload:unknown}>(
      `select id,received_at,payload from mini_research_events
       where (payload - 'id' - 'occurrences' - 'apkVersion')=$1::jsonb
       and id>$2 order by id limit 501`,[encoded,request.after??'00000000-0000-0000-0000-000000000000']);
    const items=rows.slice(0,500);
    return {schema:1,items,next:rows.length>500?items[items.length-1]!.id:null};
  });
}
