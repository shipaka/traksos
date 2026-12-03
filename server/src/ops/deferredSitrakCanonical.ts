import { readFileSync, statSync } from 'node:fs';
import { createDb } from '../db/index.ts';
import { checkLocalArtifact } from '../domain/deferredSitrakDecisions.ts';
import { prepareScopedCanonical, acceptScopedCanonical } from '../domain/deferredSitrakCanonical.ts';

function read(path:string|URL){
  if(statSync(path).size>100_000_000)throw Error('Input exceeds 100 MB');
  return readFileSync(path);
}
async function main(){
  const [mode,root,evidence,journal,snapshot,response,priorAuth,scopedAuth,auth,...extra]=process.argv.slice(2);
  if(!root||!evidence||!journal||!snapshot||!response||!priorAuth||!scopedAuth||!auth||extra.length||!['plan','apply'].includes(mode))
    throw Error('Usage: tsx src/ops/deferredSitrakCanonical.ts plan|apply <artifact-dir> <evidence.json> <journal.json> <catalog.json> <response.json> <handoff-authorization.json> <scoped-authorization.json> <canonical-authorization.json>');
  if(process.env.NODE_ENV==='production')throw Error('Canonical acceptance forbidden in production');
  const database=process.env.DEFERRED_HANDOFF_DATABASE,role=process.env.DEFERRED_HANDOFF_ROLE,
    handoffKey=process.env.DEFERRED_HANDOFF_PUBLIC_KEY_FILE,stagingKey=process.env.DEFERRED_SCOPED_PUBLIC_KEY_FILE,canonicalKey=process.env.DEFERRED_CANONICAL_PUBLIC_KEY_FILE;
  if(!database||!role||!handoffKey||!stagingKey||!canonicalKey)throw Error('Explicit isolated target and three trusted public key files required');
  const policy={database,role,publicKeyPem:read(handoffKey).toString('utf8'),stagingPublicKeyPem:read(stagingKey).toString('utf8'),canonicalPublicKeyPem:read(canonicalKey).toString('utf8')};
  const input={
    source:read(new URL('../../data/dtc-candidates/sitrak/unresolved.json',import.meta.url)),
    registry:read(new URL('../../../docs/dtc-review/SITRAK_DEFERRED_R4_20261202.json',import.meta.url)),
    evidence:read(evidence),journal:read(journal),snapshot:read(snapshot),
    verify:(hash:string)=>checkLocalArtifact(root,hash),asOf:new Date().toISOString()
  };
  const responseBytes=read(response),prior=JSON.parse(read(priorAuth).toString('utf8'));
  const scoped=JSON.parse(read(scopedAuth).toString('utf8')),signed=JSON.parse(read(auth).toString('utf8'));
  const plan=prepareScopedCanonical(input,responseBytes,prior,scoped,signed,policy);
  if(mode==='plan'){console.log(JSON.stringify({mode:'plan',liveCatalogChecked:false,canonicalKey:[plan.content.protocol,plan.content.make,plan.content.ecu,plan.content.code],revision:plan.revision,publicationAllowed:false},null,2));return;}
  if(process.env.DEFERRED_CANONICAL_ENABLE!=='true')throw Error('Explicit canonical apply enable required');
  const url=process.env.DEFERRED_HANDOFF_DATABASE_URL;
  if(!url)throw Error('Explicit isolated PostgreSQL URL required');
  const parsed=new URL(url);
  if(!['postgres:','postgresql:'].includes(parsed.protocol)||decodeURIComponent(parsed.pathname.slice(1))!==database||decodeURIComponent(parsed.username)!==role)
    throw Error('Database URL does not match signed target');
  const db=await createDb(url);
  try{
    console.log(JSON.stringify(await acceptScopedCanonical(db,{...input,asOf:new Date().toISOString()},responseBytes,prior,scoped,signed,policy),null,2));
  }finally{await db.close();}
}
main().catch(error=>{console.error(error instanceof Error?error.message:String(error));process.exitCode=1;});
