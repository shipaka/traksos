import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

function read(script) {
  return JSON.parse(execFileSync(process.execPath,[new URL(script,import.meta.url).pathname,'--editorial-json'],{encoding:'utf8'}));
}
const mb=read('./review-mercedes-trailer-route-20261211.mjs');
const sc=read('./review-scania-bci-evidence-20261211.mjs');
assert.equal(mb.summary.publicRows+sc.summary.publicRows,0);
const archives={
  'mercedes-trailer':mb.references.map(r=>({id:r.id,scope:r.scope,source:r.source,kind:r.material,line:r.repositoryLine})),
  'scania-bci':sc.routeIndex.map(r=>({id:r.id,scope:r.route,source:r.source,kind:r.layer,line:r.sourceLine})),
};
const index=new Map(Object.entries(archives).map(([name,rows])=>[name,new Map(rows.map(r=>[r.id,r]))]));
assert.deepEqual([...index.values()].map(x=>x.size),[108,161]);
function lookup(archive,scope,source,id) {
  if(!archive||!scope||!source||!id) return {state:'clarify'};
  const r=index.get(archive)?.get(id);
  if(!r||scope!==r.scope||source!==r.source) return {state:'no-substitute'};
  return {state:'editorial-only',archive,scope,source,id,kind:r.kind,line:r.line};
}
let cases=0;
for(const [archive,rows] of Object.entries(archives)) for(const r of rows) {
  assert.ok(Number.isInteger(r.line)&&r.line>0);
  assert.deepEqual(lookup(archive,r.scope,r.source,r.id),{state:'editorial-only',archive,...r});cases++;
  for(const candidate of [lookup('',r.scope,r.source,r.id),lookup(archive,'',r.source,r.id),lookup(archive,r.scope,'',r.id),lookup(archive,r.scope,r.source,'')]){
    assert.deepEqual(candidate,{state:'clarify'});cases++;
  }
  for(const candidate of [
    lookup(archive==='scania-bci'?'mercedes-trailer':'scania-bci',r.scope,r.source,r.id),
    lookup(archive,r.scope+'-similar',r.source,r.id),
    lookup(archive,r.scope,r.source+'-alternate',r.id),
    lookup(archive,r.scope,r.source,r.id+'-similar')]){
    assert.deepEqual(candidate,{state:'no-substitute'});cases++;
  }
}
assert.equal(mb.crossrefs.length,14);
assert.equal(sc.triage.length,16);
assert.equal(mb.crossrefs.filter(x=>x.state==='hold_cross_scope').length,6);
assert.equal(sc.summary.triageCrossSource.length,2);
console.log(JSON.stringify({references:269,mercedes:108,scania:161,archiveGroups:31,scenariosHeld:30,crossScopeOrSource:8,routeChecks:cases,publicRows:0}));
