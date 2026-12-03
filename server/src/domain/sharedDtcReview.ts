import type { Db } from '../db/index.ts';
interface Candidate {
  id:string; protocol:string; make:string; ecu:string; variant:string; code:string;
  description:string; source_url:string; review_state:string; origin?:string;
}
export interface ReviewDecision {
  candidateId:string; reviewer:string; reason:string;
  decision:'accepted'|'rejected';
  titleEn?:string; titleRu?:string; sourceLicense?:string;
}
function checked(v:unknown,max:number):string {
  if(typeof v!=='string'||!v.trim()||v.length>max||/[\u0000-\u001f\u007f]/.test(v))throw Error('Invalid review field');
  return v.trim();
}
export function canonicalCandidateKey(c:Candidate){
  // Variant is never discarded or interpreted as a wildcard.
  return [c.protocol,c.make,JSON.stringify([c.ecu,c.variant]),c.code] as const;
}
export async function reviewCandidate(db:Db,input:ReviewDecision){
  const id=checked(input.candidateId,64);
  if(!/^[a-f0-9]{64}$/.test(id))throw Error('Invalid candidate ID');
  const reviewer=checked(input.reviewer,120),reason=checked(input.reason,2000);
  if(input.decision!=='accepted'&&input.decision!=='rejected')throw Error('Invalid decision');
  const accept=input.decision==='accepted';
  const titleEn=accept?checked(input.titleEn,250):null;
  const titleRu=accept?checked(input.titleRu,250):null;
  const license=accept?checked(input.sourceLicense,250):null;
  return db.tx(async q=>{
    const c=await q.one<Candidate>('select id,protocol,make,ecu,variant,code,description,source_url,review_state,origin from diagnostic_code_candidates where id=$1 for update',[id]);
    if(!c||c.review_state!=='pending')throw Error('Candidate missing or already reviewed');
    let key:readonly string[]=[];
    if(accept){
      if(c.origin?.toUpperCase()==='SITRAK_DEFERRED_SCOPED_V1'||c.variant.toUpperCase().startsWith('SCOPE-SHA256:'))throw Error('Scoped deferred candidate requires a separate applicability-preserving acceptance gate');
      key=canonicalCandidateKey(c);
      const competing=await q.one('select id from diagnostic_code_candidates where protocol=$1 and make=$2 and ecu=$3 and variant=$4 and code=$5 and description<>$6 and review_state<>\'rejected\' limit 1',[c.protocol,c.make,c.ecu,c.variant,c.code,c.description]);
      if(competing)throw Error('Conflicting candidate: resolve manually before acceptance');
      const existing=await q.one('select code from diagnostic_codes where protocol=$1 and make=$2 and (ecu=$3 or ecu=$4) and code=$5 limit 1',[c.protocol,c.make,c.ecu,key[2],c.code]);
      if(existing)throw Error('Canonical collision: existing record preserved');
      // Deliberately not approved, and no publication row is created.
      const inserted=await q.query('insert into diagnostic_codes(protocol,make,ecu,code,title_en,title_ru,source_url,source_license,review_state) values ($1,$2,$3,$4,$5,$6,$7,$8,\'unverified\') on conflict (protocol,make,ecu,code) do nothing returning code',[...key,titleEn,titleRu,c.source_url,license]);
      if(inserted.length!==1)throw Error('Concurrent canonical collision');
    }
    await q.query('insert into diagnostic_code_review_log(candidate_id,decision,reviewer,reason,canonical_protocol,canonical_make,canonical_ecu,canonical_code) values ($1,$2,$3,$4,$5,$6,$7,$8)',[id,input.decision,reviewer,reason,key[0]??null,key[1]??null,key[2]??null,key[3]??null]);
    await q.query('update diagnostic_code_candidates set review_state=$2 where id=$1',[id,input.decision]);
    return {id,decision:input.decision,canonicalKey:key,published:false};
  });
}
