import type { Db,Queryable } from '../db/index.ts';
import { canonicalDtc,dtcRevision,type DtcContent,type DtcApplicability } from './sharedDtcCatalog.ts';
type CanonicalRow=Omit<DtcContent,'applicability'>&{editorial_master_only:boolean};
type Link={canonical_protocol:string;canonical_make:string;canonical_ecu:string;canonical_code:string};
interface Input {
  candidateId:string; publisher:string; reason:string; audience:'driver'|'master';
  permissionBasis:string; applicability:DtcApplicability[]; expectedRevision?:string;
}
function str(v:unknown,max:number,empty=false):string{
  if(typeof v!=='string'||(!empty&&!v.trim())||v.length>max||/[\u0000-\u001f\u007f]/.test(v))throw Error('Invalid publication field');
  return v.trim();
}
function https(v:unknown):string{
  const s=str(v,2000),u=new URL(s);
  if(u.protocol!=='https:'||u.username||u.password)throw Error('HTTPS evidence URL required');
  return s;
}
function year(v:unknown):number|null{
  if(v===null)return null;
  if(typeof v!=='number'||!Number.isInteger(v)||v<1900||v>2100)throw Error('Invalid model year');
  return v;
}
export function normalizePublication(input:Input){
  const candidateId=str(input.candidateId,64);
  if(!/^[a-f0-9]{64}$/.test(candidateId))throw Error('Invalid candidate ID');
  if(input.audience!=='driver'&&input.audience!=='master')throw Error('Invalid audience');
  if(!Array.isArray(input.applicability)||input.applicability.length>500)throw Error('Invalid applicability list');
  const ids=new Set<string>();
  const applicability=input.applicability.map(a=>{
    const id=str(a.id,180);
    if(ids.has(id))throw Error('Duplicate applicability ID');ids.add(id);
    if(a.vehicle_kind!=='truck'&&a.vehicle_kind!=='trailer'&&a.vehicle_kind!=='component')throw Error('Invalid vehicle kind');
    const year_from=year(a.year_from),year_to=year(a.year_to);
    if((year_from===null)!==(year_to===null)||(year_from!==null&&year_to!==null&&year_from>year_to))throw Error('Incomplete or reversed year range');
    const vehicle_make=str(a.vehicle_make,120),vehicle_model=str(a.vehicle_model,120);
    const component_variant=str(a.component_variant,180);
    const system_name=str(a.system_name,120);
    if([vehicle_make,vehicle_model,component_variant,system_name].some(v=>['*','UNKNOWN','НЕИЗВЕСТНО'].includes(v.toUpperCase())))throw Error('Unknown applicability is not a wildcard');
    return {id,vehicle_kind:a.vehicle_kind,vehicle_make,vehicle_model,generation:str(a.generation,120,true),year_from,year_to,component_variant,system_name,evidence_url:https(a.evidence_url)};
  });
  return {candidateId,publisher:str(input.publisher,120),reason:str(input.reason,2000),audience:input.audience,permissionBasis:str(input.permissionBasis,2000),applicability,expectedRevision:input.expectedRevision};
}
async function plan(q:Queryable,input:ReturnType<typeof normalizePublication>,lock:boolean){
  const link=await q.one<Link>("select canonical_protocol,canonical_make,canonical_ecu,canonical_code from diagnostic_code_review_log where candidate_id=$1 and decision='accepted'",[input.candidateId]);
  if(!link)throw Error('Accepted candidate required');
  const key=[link.canonical_protocol,link.canonical_make,link.canonical_ecu,link.canonical_code];
  const row=await q.one<CanonicalRow>('select protocol,make,ecu,code,title_en,title_ru,detail_en,detail_ru,source_url,source_license,review_state,editorial_master_only from diagnostic_codes where protocol=$1 and make=$2 and ecu=$3 and code=$4'+(lock?' for update':''),key);
  if(!row||row.review_state!=='unverified')throw Error('Unpublished canonical record required');
  if(row.editorial_master_only===true&&input.audience!=='master')throw Error('Professional editorial card requires master audience');
  if(!row.title_en.trim()||!row.title_ru?.trim()||!row.source_license.trim())throw Error('Reviewed bilingual titles and licence required');
  https(row.source_url);
  const old=await q.one('select code from diagnostic_code_publication where protocol=$1 and make=$2 and ecu=$3 and code=$4',key);
  const associations=await q.one('select id from diagnostic_code_applicability where protocol=$1 and make=$2 and ecu=$3 and code=$4 limit 1',key);
  if(old||associations)throw Error('Existing publication or applicability; first publication only');
  // No invented association. Empty applicability is valid for code-only search.
  const content=canonicalDtc({...row,review_state:'approved',applicability:input.applicability});
  return {key,content,revision:dtcRevision(content)};
}
export async function publishCandidate(db:Db,raw:Input,apply=false){
  const input=normalizePublication(raw);
  return db.tx(async q=>{
    const p=await plan(q,input,apply);
    if(!apply)return {published:false,revision:p.revision,content:p.content,audience:input.audience};
    if(input.expectedRevision!==p.revision)throw Error('Reviewed revision mismatch; dry-run again');
    for(const a of p.content.applicability){
      await q.query('insert into diagnostic_code_applicability(id,protocol,make,ecu,code,vehicle_kind,vehicle_make,vehicle_model,generation,year_from,year_to,component_variant,system_name,evidence_url) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',[a.id,...p.key,a.vehicle_kind,a.vehicle_make,a.vehicle_model,a.generation,a.year_from,a.year_to,a.component_variant,a.system_name,a.evidence_url]);
    }
    const updated=await q.query("update diagnostic_codes set review_state='approved',updated_at=now() where protocol=$1 and make=$2 and ecu=$3 and code=$4 and review_state='unverified' returning code",p.key);
    if(updated.length!==1)throw Error('Concurrent publication');
    await q.query('insert into diagnostic_code_publication(protocol,make,ecu,code,content_sha256,audience,permission_basis) values ($1,$2,$3,$4,$5,$6,$7)',[...p.key,p.revision,input.audience,input.permissionBasis]);
    await q.query('insert into diagnostic_code_publish_log(candidate_id,protocol,make,ecu,code,revision,publisher,reason,audience,permission_basis) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[input.candidateId,...p.key,p.revision,input.publisher,input.reason,input.audience,input.permissionBasis]);
    return {published:true,revision:p.revision,content:p.content,audience:input.audience};
  });
}
