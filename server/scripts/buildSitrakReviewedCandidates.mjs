// Offline only. Run from server:
// node scripts/buildSitrakReviewedCandidates.mjs data/dtc-upstream/sitrak/error-codes.json data/dtc-audit/sitrak-qa-v1.json /new/output
// The existing raw generator is reused; no DB writes, no publishing, no automatic application of translations.
import { readFile,writeFile,mkdir,mkdtemp,rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join,resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

const RAW_BLOB='02fab48dde533fb1f66ad1a03ddae6fca790b7d7';
const QA_BLOB='5da6b87b7994c3112966f0be2c8fef8667fcb092';
const blob=raw=>createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');
const knownFlags=new Set(['missing_en','ru_candidate','missing_ru','mixed_en','protocol_review','not_decimal_j1939_pair','semantic_review','normalized_ecas_conflict','code_only_description','ogp2_encoded_pair_mismatch','scr_dtc_repeat']);
const reviewSystems=new Set(['KNORREBS','ECAS_KNORR','KNORRABS8','PCU','AMT_ZF_DTCs']);
const scalar=v=>String(v??'').trim();
const rowNumber=locator=>{
  const m=/^Row ([1-9]\d*);/.exec(locator??'');
  if(!m)throw Error('Missing source ordinal');
  return Number(m[1]);
};
const key=r=>JSON.stringify([r.protocol,r.make,r.ecu,r.variant,r.code]);

export function gateCandidates(raw,qa,packs,unresolved){
  if(!Array.isArray(raw)||!raw.length||qa.schema!==1||qa.sourceGitBlob!==RAW_BLOB||
    qa.status!=='audit_only_not_importable_not_oem_verified'||qa.inputRows!==raw.length||
    !Array.isArray(qa.rows)||qa.flaggedRows!==qa.rows.length)throw Error('Invalid audit envelope');
  const annotations=new Map(),observed={};
  for(const a of qa.rows){
    const r=raw[a.row-1];
    if(!Number.isSafeInteger(a.row)||!r||annotations.has(a.row)||
      a.system!==r.system||a.spn!==(r.spn??null)||a.fmi!==(r.fmi??null)||a.dtc!==(r.dtc??null)||
      !Array.isArray(a.flags)||!a.flags.length||new Set(a.flags).size!==a.flags.length||
      a.flags.some(f=>!knownFlags.has(f)))throw Error('Invalid audit row '+a.row);
    if(a.flags.includes('ru_candidate')!==Boolean(typeof a.ruCandidate==='string'&&a.ruCandidate.trim())||
      (a.flags.includes('ru_candidate')&&a.reviewStatus!=='linguistic_candidate_not_oem_verified'))throw Error('Invalid translation candidate '+a.row);
    for(const f of a.flags)observed[f]=(observed[f]??0)+1;
    annotations.set(a.row,a);
  }
  if(JSON.stringify(Object.entries(observed).sort())!==JSON.stringify(Object.entries(qa.counts??{}).sort()))throw Error('Audit counts mismatch');
  const seen=new Set(), candidates=new Map(), byIdentity=new Map(), byAlias=new Map();
  for(const pack of packs){
    if(pack.schema!==1||!Array.isArray(pack.records)||!Array.isArray(pack.aliases))throw Error('Invalid generated package');
    for(const r of pack.records){
      const n=rowNumber(r.locator),x=raw[n-1];
      if(!x||seen.has(n)||r.evidence!=='candidate'||r.make!=='SITRAK'||r.variant!=='UNSPECIFIED'||
        r.ecu!==scalar(x.system).toUpperCase())throw Error('Unexpected generated row '+n);
      seen.add(n);candidates.set(n,r);
      const k=key(r),group=byIdentity.get(k)??[];
      group.push(n);byIdentity.set(k,group);
      const dtc=scalar(x.dtc).toUpperCase();
      if(dtc){const ak=JSON.stringify([r.make,r.ecu,r.variant,dtc]),v=byAlias.get(ak)??[];v.push(n);byAlias.set(ak,v);}
    }
    // Old alias records are intentionally not emitted, even if their primary row passes.
    for(const alias of pack.aliases)if(!candidates.has(rowNumber(alias.locator)))throw Error('Orphan source alias');
  }
  for(const u of unresolved){
    if(!Number.isSafeInteger(u.row)||!raw[u.row-1]||seen.has(u.row))throw Error('Invalid unresolved row');
    seen.add(u.row);
  }
  if(seen.size!==raw.length)throw Error('Incomplete source coverage');
  const conflicts=new Set([...byIdentity.values(),...byAlias.values()].filter(v=>v.length>1).flat());
  const output=[],review=[],counts={};
  for(let i=0;i<raw.length;i++){
    const n=i+1,x=raw[i],r=candidates.get(n),a=annotations.get(n),reasons=new Set();
    for(const f of a?.flags??[])if(f!=='missing_en')reasons.add(f);
    if(!r)reasons.add('upstream_unresolved');
    if(reviewSystems.has(x.system))reasons.add('protocol_review');
    if(!scalar(x.description_ru))reasons.add('missing_ru');
    if(/[А-Яа-яЁё]/.test(scalar(x.description_en)))reasons.add('mixed_en');
    if(conflicts.has(n))reasons.add('identity_or_alias_collision');
    if(reasons.size){
      for(const f of reasons)counts[f]=(counts[f]??0)+1;
      review.push({row:n,system:x.system,reasons:[...reasons].sort(),original:x,...(a?.ruCandidate?{ruCandidate:a.ruCandidate}:{})});
    }else{
      // Do not infer verified evidence or overwrite source text.
      output.push({row:n,record:r});
    }
  }
  if(output.length+review.length!==raw.length)throw Error('Partition mismatch');
  const resultPacks=[];
  for(let i=0;i<output.length;i+=1000)resultPacks.push({schema:1,origin:'SITRAK / МегаДата CC BY 4.0',records:output.slice(i,i+1000).map(x=>x.record),aliases:[]});
  return {packs:resultPacks,review,manifest:{schema:1,sourceGitBlob:qa.sourceGitBlob,inputRows:raw.length,
    candidateRows:output.length,heldRows:review.length,holdReasons:counts,aliasPolicy:'all withheld',
    status:'candidate_only_not_oem_verified',publication:'not authorized',credit:'МегаДата / https://megadata.pro / CC BY 4.0'}};
}
async function main(){
  const [source,audit,destination]=process.argv.slice(2);
  if(!source||!audit||!destination)throw Error('Usage: source audit new-output-directory');
  const [raw,qa]=await Promise.all([readFile(source),readFile(audit)]);
  if(blob(raw)!==RAW_BLOB||blob(qa)!==QA_BLOB)throw Error('Pinned source or audit blob mismatch');
  const temp=await mkdtemp(join(tmpdir(),'sitrak-qa-'));
  try{
    const generated=join(temp,'generated');
    execFileSync(process.execPath,[fileURLToPath(new URL('./buildSitrakCandidatePacks.mjs',import.meta.url)),resolve(source),generated],{stdio:'ignore'});
    const manifest=JSON.parse(await readFile(join(generated,'manifest.json'),'utf8'));
    if(manifest.upstreamGitBlob!==RAW_BLOB)throw Error('Generated source mismatch');
    const packs=await Promise.all(manifest.packages.map(p=>readFile(join(generated,p.file),'utf8').then(JSON.parse)));
    const unresolved=JSON.parse(await readFile(join(generated,'unresolved.json'),'utf8'));
    const result=gateCandidates(JSON.parse(raw.toString('utf8')),JSON.parse(qa.toString('utf8')),packs,unresolved);
    // New destination only; never overwrite existing candidate files.
    await mkdir(destination,{mode:0o700});
    const write=(name,value)=>writeFile(join(destination,name),JSON.stringify(value)+'\n',{flag:'wx',mode:0o600});
    for(let i=0;i<result.packs.length;i++)await write('part-'+String(i+1).padStart(2,'0')+'.json',result.packs[i]);
    await write('review-queue.json',result.review);
    await write('manifest.json',result.manifest); // completion marker written last
    console.log(JSON.stringify(result.manifest,null,2));
  }finally{await rm(temp,{recursive:true,force:true});}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await main();
