import { readFileSync, statSync } from 'node:fs';
import { checkLocalArtifact } from '../domain/deferredSitrakDecisions.ts';
import { buildDeferredModeration, inspectDeferredModerationResponse } from '../domain/deferredSitrakModeration.ts';

function read(path:string|URL){
  if(statSync(path).size>100_000_000)throw Error('Input exceeds 100 MB');
  return readFileSync(path);
}
try{
  const [mode,root,evidence,journal,snapshot,response,...extra]=process.argv.slice(2);
  if(!root||!evidence||!journal||!snapshot||extra.length||
    (mode==='report'?response!==undefined:mode==='review'?!response:true))
    throw Error('Usage: tsx src/ops/deferredSitrakModeration.ts report <artifact-dir> <evidence.json> <journal.json> <catalog.json> | review <artifact-dir> <evidence.json> <journal.json> <catalog.json> <response.json>');
  const input={
    source:read(new URL('../../data/dtc-candidates/sitrak/unresolved.json',import.meta.url)),
    registry:read(new URL('../../../docs/dtc-review/SITRAK_DEFERRED_R4_20261202.json',import.meta.url)),
    evidence:read(evidence),journal:read(journal),snapshot:read(snapshot),
    verify:(hash:string)=>checkLocalArtifact(root,hash),asOf:new Date().toISOString()
  };
  const result=mode==='report'?buildDeferredModeration(input):
    inspectDeferredModerationResponse(input,JSON.parse(read(response).toString('utf8')));
  console.log(JSON.stringify(result,null,2));
}catch(error){
  console.error(error instanceof Error?error.message:String(error));process.exitCode=1;
}
