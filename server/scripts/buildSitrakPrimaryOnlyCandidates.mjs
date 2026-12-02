// Separate, offline candidate preparation. Conservative gate remains unchanged.
import { readFile,writeFile,mkdir,mkdtemp,rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join,resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { gateCandidates } from './buildSitrakReviewedCandidates.mjs';

const RAW='02fab48dde533fb1f66ad1a03ddae6fca790b7d7';
const AUDIT='5da6b87b7994c3112966f0be2c8fef8667fcb092';
const GATE='8a8db5fb187c39d62403441c26006a789300099b';
const GENERATOR='d3b1047fc7406c1d0c9b310e12456ba16427fecf';
const SOURCE='https://github.com/STAS63-bit/sitrak-error-codes/blob/fdb0c0d9daf0643975b0ff62e0ff69ef9c07f742/error-codes.json';
const CREDIT='МегаДата / https://megadata.pro / CC BY 4.0 / https://creativecommons.org/licenses/by/4.0/';
const ORIGIN='SITRAK / МегаДата CC BY 4.0';
const clean=v=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim():'';
const scalar=v=>String(v??'').trim();
const ordinal=r=>Number(/^Row ([1-9]\d*);/.exec(r.locator)?.[1]);
const identity=r=>JSON.stringify([r.protocol,r.make,r.ecu,r.variant,r.code]);
const aliasKey=(r,x)=>JSON.stringify([r.make,r.ecu,r.variant,scalar(x.dtc).toUpperCase()]);
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
function add(map,key,n){const list=map.get(key)??[];list.push(n);map.set(key,list);}

// Only additions relative to the conservative candidate output, never a second catalogue.
export function primaryOnlyCandidates(raw,qa,packs,unresolved){
  const baseline=gateCandidates(raw,qa,packs,unresolved);
  const records=new Map(),primary=new Map(),aliases=new Map();
  for(const pack of packs)for(const r of pack.records){
    const n=ordinal(r),x=raw[n-1];
    if(!x||records.has(n))throw Error('Invalid source ordinal');
    records.set(n,r);
    add(primary,identity(r),n);
    if(scalar(x.dtc))add(aliases,aliasKey(r,x),n);
  }
  const eligible=[],remaining=[],blockedAliasGroups=new Map();
  const baselineRows=new Set(baseline.packs.flatMap(p=>p.records.map(ordinal)));
  for(const h of baseline.review){
    const n=h.row,x=raw[n-1],r=records.get(n);
    const group=r&&scalar(x.dtc)?aliases.get(aliasKey(r,x)):undefined;
    if(h.reasons.length!==1||h.reasons[0]!=='identity_or_alias_collision'||
      !r||primary.get(identity(r))?.length!==1||!group||group.length<2){
      remaining.push(h);continue;
    }
    // This policy is only for complete numeric SPN/FMI pairs, not guessed OEM/UDS.
    const spn=scalar(x.spn),fmi=scalar(x.fmi);
    if(!/^\d{1,6}$/.test(spn)||Number(spn)>524287||!/^\d{1,2}$/.test(fmi)||Number(fmi)>31){
      remaining.push(h);continue;
    }
    const dtc=clean(x.dtc).toUpperCase(),ru=clean(x.description_ru),en=clean(x.description_en);
    const expected={protocol:'J1939',make:'SITRAK',ecu:clean(x.system).toUpperCase(),variant:'UNSPECIFIED',
      code:Number(spn)+':'+Number(fmi),description:[ru?'RU: '+ru:'',en?'EN: '+en:''].filter(Boolean).join(' | '),
      source:SOURCE,locator:'Row '+n+'; SPN='+spn+'; FMI='+fmi+'; DTC='+dtc+'; '+CREDIT,evidence:'candidate'};
    if(!ru||Object.keys(r).length!==Object.keys(expected).length||
      Object.entries(expected).some(([k,v])=>r[k]!==v))throw Error('Source record mismatch at '+n);
    if(baselineRows.has(n))throw Error('Baseline overlap');
    eligible.push({row:n,record:expected});
    const k=aliasKey(r,x);
    blockedAliasGroups.set(k,{key:JSON.parse(k),sourceRows:group});
  }
  const resultPacks=[];
  for(let i=0;i<eligible.length;i+=1000)resultPacks.push({schema:1,origin:ORIGIN,records:eligible.slice(i,i+1000).map(e=>e.record),aliases:[]});
  if(eligible.length+remaining.length!==baseline.review.length||baselineRows.size!==baseline.manifest.candidateRows)
    throw Error('Partition mismatch');
  return {packs:resultPacks,remaining,blockedAliasGroups:[...blockedAliasGroups.values()],
    manifest:{schema:1,sourceGitBlob:qa.sourceGitBlob,policy:'primary_only_additional_candidates_v1',
      baselineCandidateRows:baseline.manifest.candidateRows,additionalCandidateRows:eligible.length,
      remainingHeldRows:remaining.length,inputRows:raw.length,aliasPolicy:'all withheld',
      status:'candidate_only_not_oem_verified',publication:'not authorized',credit:CREDIT}};
}

async function main(){
  const [flag,source,audit,destination,...extra]=process.argv.slice(2);
  if(flag!=='--prepare-candidates'||!source||!audit||!destination||extra.length)throw Error('Usage: --prepare-candidates source audit new-output-directory');
  const gatePath=fileURLToPath(new URL('./buildSitrakReviewedCandidates.mjs',import.meta.url));
  const generatorPath=fileURLToPath(new URL('./buildSitrakCandidatePacks.mjs',import.meta.url));
  const [raw,qa,gate,gen]=await Promise.all([source,audit,gatePath,generatorPath].map(p=>readFile(p)));
  if(blob(raw)!==RAW||blob(qa)!==AUDIT||blob(gate)!==GATE||blob(gen)!==GENERATOR)throw Error('Pinned input mismatch');
  const temp=await mkdtemp(join(tmpdir(),'sitrak-primary-'));
  try{
    const generated=join(temp,'generated');
    execFileSync(process.execPath,[generatorPath,resolve(source),generated],{stdio:'ignore'});
    const manifest=JSON.parse(await readFile(join(generated,'manifest.json'),'utf8'));
    if(manifest.upstreamGitBlob!==RAW)throw Error('Generated source mismatch');
    const packs=await Promise.all(manifest.packages.map(p=>readFile(join(generated,p.file),'utf8').then(JSON.parse)));
    const unresolved=JSON.parse(await readFile(join(generated,'unresolved.json'),'utf8'));
    const result=primaryOnlyCandidates(JSON.parse(raw.toString('utf8')),JSON.parse(qa.toString('utf8')),packs,unresolved);
    // Exact pinned edition counts: stop rather than silently broaden or shrink admission.
    if(result.manifest.baselineCandidateRows!==3283||result.manifest.additionalCandidateRows!==2165||
      result.manifest.remainingHeldRows!==2594||result.manifest.inputRows!==8042)throw Error('Unexpected pinned edition partition');
    await mkdir(destination,{mode:0o700});
    const write=(name,value)=>writeFile(join(destination,name),JSON.stringify(value)+'\n',{flag:'wx',mode:0o600});
    for(let i=0;i<result.packs.length;i++)await write('part-'+String(i+1).padStart(2,'0')+'.json',result.packs[i]);
    await write('remaining-review.json',result.remaining);
    await write('blocked-alias-groups.json',result.blockedAliasGroups);
    await write('manifest.json',{...result.manifest,auditGitBlob:AUDIT,gateGitBlob:GATE,generatorGitBlob:GENERATOR});
    console.log(JSON.stringify(result.manifest,null,2));
  }finally{await rm(temp,{recursive:true,force:true});}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await main();
