import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Editorial routing only. Deliberately does not export the source descriptions,
// wire colours, contact or fuse values, electrical measurements or procedures.
const archivePath='mini-diagnostic/docs/research-data/mercedes-trailer-electrical-r27-20261207.json';
const raw=readFileSync(new URL('../'+archivePath,import.meta.url),'utf8');
const source=JSON.parse(raw);
assert.equal(source.schema,'research_only_not_importable');
assert.equal(source.publish,false);
assert.equal(source.active_commands,false);
assert.deepEqual(source.dtc_definitions,[]);
const idLines=new Map();
for(const [i,line] of raw.split('\n').entries()){
  const id=line.match(/^\s*"id":\s*"([^"]+)",?\s*$/)?.[1];
  if(id){ assert.ok(!idLines.has(id),'duplicate source id: '+id);idLines.set(id,i+1); }
}
const docs=new Set(source.sources.map(x=>x.id));
const definitions={
  'GM07/legend':['bm930-archive','branch-labels',12],
  'GM08/X25':['bm930-archive','connector-reference-2008',15],
  'MP2/X11':['bm930-archive','connector-reference-2003',15],
  'MP2/component':['bm930-archive','component-index-2003',6],
  'NET03/network':['bm930-archive','network-index-2003',6],
  'BA14/SCA':['bm963-964-sca-04-2014','gm-fuse-reference',9],
  'BA14/single-SAM':['bm963-964-single-sam-04-2014','gm-fuse-reference',10],
  'GEN5/component':['gen5-metadata','component-index',6],
  'GEN5SOCKET/document':['gen5-metadata','socket-document-index',1],
  'GEN5POWER/document':['gen5-metadata','power-document-index',1],
  'GEN5CAN/document':['gen5-metadata','network-document-index',1],
  'ATEGO/component':['atego-972.899-index','component-index',13],
  'HALDEX/cable':['haldex-ebplus-cable-only','trailer-cable-reference',7],
  'HALDEX/measurement':['haldex-ebplus-cable-only','bench-evidence-review-only',6],
};
const hits=new Map();
const references=new Map();
for(const row of source.rows){
  assert.equal(row.publish,false);
  assert.ok(idLines.has(row.id)&&!references.has(row.id),row.id);
  assert.ok(docs.has(row.source),row.id);
  const key=row.source+'/'+row.group;
  const definition=definitions[key];assert.ok(definition,'unmapped '+row.id);
  const [scope,material]=definition;
  hits.set(key,1+(hits.get(key)??0));
  references.set(row.id,{
    id:row.id,scope,material,source:row.source,
    repositoryLine:idLines.get(row.id),
    state:'editorial_hold_no_fitment_or_rights',
  });
}
assert.equal(references.size,108);
assert.equal(hits.size,Object.keys(definitions).length);
for(const [key,[,,size]] of Object.entries(definitions))assert.equal(hits.get(key),size,key);
const crossrefs=source.triage.map(item=>{
  assert.equal(item.publish,false,item.id);
  assert.equal(new Set(item.refs).size,item.refs.length,item.id);
  const scopes=[...new Set(item.refs.map(id=>{
    const r=references.get(id);assert.ok(r,item.id+' unresolved '+id);return r.scope;
  }))];
  const evidenceGroups=[...new Set(item.refs.map(id=>{
    const r=references.get(id);return r.source+'/'+r.material;
  }))];
  return {id:item.id,repositoryLine:idLines.get(item.id),scopes,refs:item.refs,
    state:scopes.length>1?'hold_cross_scope':evidenceGroups.length>1?'hold_cross_evidence':'hold_single_scope_review'};
});
assert.equal(crossrefs.length,14);
const grouped=Object.fromEntries([...new Set([...references.values()].map(x=>x.scope))]
  .map(scope=>[scope,[...references.values()].filter(x=>x.scope===scope).length]));
assert.deepEqual(grouped,{'bm930-archive':54,'bm963-964-sca-04-2014':9,
  'bm963-964-single-sam-04-2014':10,'haldex-ebplus-cable-only':13,'gen5-metadata':9,'atego-972.899-index':13});
const triageGrouped=Object.fromEntries([...new Set(crossrefs.map(x=>x.state))]
  .map(state=>[state,crossrefs.filter(x=>x.state===state).map(x=>x.id)]));
const summary={archivePath, references:references.size, evidenceGroups:hits.size, scopes:grouped,
  triage:triageGrouped, publicRows:0};
if(process.argv.includes('--editorial-json')){
  console.log(JSON.stringify({summary,references:[...references.values()],crossrefs},null,2));
}else{
  console.log(JSON.stringify(summary,null,2));
}
