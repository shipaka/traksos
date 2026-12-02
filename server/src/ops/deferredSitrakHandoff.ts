import { readFileSync, statSync } from 'node:fs';
import { createDb } from '../db/index.ts';
import { checkLocalArtifact } from '../domain/deferredSitrakDecisions.ts';
import { prepareDeferredHandoff, insertDeferredHandoff } from '../domain/deferredSitrakHandoff.ts';

function read(path:string|URL){
  if(statSync(path).size>100_000_000)throw Error('Input exceeds 100 MB');
  return readFileSync(path);
}
async function main(){
  const [mode,root,evidence,journal,snapshot,response,authorization,...extra]=process.argv.slice(2);
  if(!['plan','apply'].includes(mode)||!root||!evidence||!journal||!snapshot||!response||!authorization||extra.length)
    throw Error('Usage: tsx src/ops/deferredSitrakHandoff.ts plan|apply <artifact-dir> <evidence.json> <journal.json> <catalog.json> <response.json> <authorization.json>');
  if(process.env.NODE_ENV==='production')throw Error('Deferred handoff is forbidden in production');
  const database=process.env.DEFERRED_HANDOFF_DATABASE,role=process.env.DEFERRED_HANDOFF_ROLE,keyFile=process.env.DEFERRED_HANDOFF_PUBLIC_KEY_FILE;
  if(!database||!role||!keyFile)throw Error('Explicit database, role and trusted public key file required');
  const policy={database,role,publicKeyPem:read(keyFile).toString('utf8')};
  const input={
    source:read(new URL('../../data/dtc-candidates/sitrak/unresolved.json',import.meta.url)),
    registry:read(new URL('../../../docs/dtc-review/SITRAK_DEFERRED_R4_20261202.json',import.meta.url)),
    evidence:read(evidence),journal:read(journal),snapshot:read(snapshot),
    verify:(hash:string)=>checkLocalArtifact(root,hash),asOf:new Date().toISOString()
  };
  const responseBytes=read(response),auth=JSON.parse(read(authorization).toString('utf8'));
  const prepared=prepareDeferredHandoff(input,responseBytes,auth,policy);
  if(mode==='plan'){
    console.log(JSON.stringify({mode:'plan',liveCatalogChecked:false,...prepared},null,2));return;
  }
  if(process.env.DEFERRED_HANDOFF_ENABLE!=='true')throw Error('Explicit apply enable required');
  const url=process.env.DEFERRED_HANDOFF_DATABASE_URL;
  if(!url)throw Error('Explicit isolated database URL required');
  const parsed=new URL(url);
  if(!['postgres:','postgresql:'].includes(parsed.protocol)||decodeURIComponent(parsed.pathname.slice(1))!==database||decodeURIComponent(parsed.username)!==role)
    throw Error('Database URL does not match signed target');
  const db=await createDb(url);
  try{
    console.log(JSON.stringify(await insertDeferredHandoff(db,{...input,asOf:new Date().toISOString()},responseBytes,auth,policy),null,2));
  }finally{await db.close();}
}
main().catch(error=>{console.error(error instanceof Error?error.message:String(error));process.exitCode=1;});
