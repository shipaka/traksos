import { readFileSync, statSync } from 'node:fs';
import { appendDeferredDecision, checkLocalArtifact, inspectDeferredDecisions } from '../domain/deferredSitrakDecisions.ts';
function read(path:string|URL){
  if(statSync(path).size>100_000_000)throw Error('Input exceeds 100 MB');
  return readFileSync(path);
}
try{
  const [mode,root,evidencePath,journalPath,requestPath,...extra]=process.argv.slice(2);
  if(!root||!evidencePath||!journalPath||extra.length||
     (mode==='inspect'?requestPath!==undefined:mode==='append'? !requestPath:true))
    throw Error('Usage: tsx src/ops/deferredSitrakDecisions.ts inspect <artifact-dir> <evidence.json> <journal.json> | append <artifact-dir> <evidence.json> <journal.json> <request.json>');
  const source=read(new URL('../../data/dtc-candidates/sitrak/unresolved.json',import.meta.url));
  const registry=read(new URL('../../../docs/dtc-review/SITRAK_DEFERRED_R4_20261202.json',import.meta.url));
  const evidence=read(evidencePath);
  const journal=JSON.parse(read(journalPath).toString('utf8'));
  const verify=(hash:string)=>checkLocalArtifact(root,hash);
  const result=mode==='inspect'?inspectDeferredDecisions(source,registry,evidence,journal,verify):
    appendDeferredDecision(source,registry,evidence,journal,verify,JSON.parse(read(requestPath).toString('utf8')));
  console.log(JSON.stringify(result,null,2));
}catch(error){
  console.error(error instanceof Error?error.message:String(error));process.exitCode=1;
}
