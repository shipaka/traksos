// Research navigation only: do not import parts, wiring, measurements or commands.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const path='mini-diagnostic/docs/research-data/scania-bci-electrical-20261207.json';
const text=readFileSync(new URL('../'+path,import.meta.url),'utf8');
const corpus=JSON.parse(text);
assert.equal(corpus.schema,'research_only_not_importable');
assert.equal(corpus.brand,'Scania');
assert.equal(corpus.publish,false);
assert.equal(corpus.active_commands,false);
assert.deepEqual(corpus.dtc_definitions,[]);
const docs=new Map(corpus.sources.map(s=>[s.id,s]));
const lineMap=new Map();
for(const [i,l] of text.split('\n').entries()){
  const id=l.match(/^\s*"id":\s*"([^"]+)",?\s*$/)?.[1];
  if(id){assert.ok(!lineMap.has(id),id);lineMap.set(id,i+1);}
}
const routes={
  UK19:'bodybuilder-uk-2019/technical-reference',
  PARTS:'bodybuilder-parts/identifiers-only',
  GEN:'configuration/latest-vehicle-must-be-confirmed',
  CAN:'configuration/evidence-only-no-operating-procedure',
  TERM:'terminology/not-fitment',
  RMI:'official-service-tools/not-third-party-compatibility',
};
const byId=new Map();
const partNumbers=new Set();
for(const [layer,rows] of [['reference',corpus.facts],['part-index',corpus.parts]]){
  for(const row of rows){
    const doc=docs.get(row.source);
    assert.ok(doc&&routes[row.source],row.id);
    assert.equal(row.publish,false,row.id);
    assert.ok(lineMap.has(row.id)&&!byId.has(row.id),row.id);
    if(doc.visualPages?.length)assert.ok(doc.visualPages.includes(row.page),row.id);
    else assert.ok(row.page==null,row.id);
    if(layer==='part-index'){
      assert.equal(row.source,'PARTS',row.id);
      assert.ok(/^\d+$/.test(row.number),row.id);
      assert.ok(!partNumbers.has(row.number),'duplicate identifier '+row.id);
      partNumbers.add(row.number);
    }else assert.notEqual(row.source,'PARTS',row.id);
    byId.set(row.id,{id:row.id,layer,source:row.source,page:row.page??null,sourceLine:lineMap.get(row.id),
      route:routes[row.source],state:layer==='part-index'?'identifier_not_fitment':'applicability_not_confirmed'});
  }
}
const group=Array.from(byId.values()).reduce((acc,x)=>{
  const k=x.source+' p'+(x.page??'online');acc[k]=(acc[k]??0)+1;return acc;
},{});
assert.deepEqual(group,{
  'UK19 p1':10,'UK19 p2':10,'UK19 p3':9,'UK19 p4':4,'UK19 p5':1,'UK19 p6':3,'UK19 p7':4,'UK19 p8':9,'UK19 p9':1,
  'GEN ponline':2,'TERM ponline':1,'CAN ponline':2,'RMI ponline':1,
  'PARTS p1':29,'PARTS p2':41,'PARTS p3':21,'PARTS p4':13,
});
const triage=corpus.triage.map(t=>{
  assert.equal(t.publish,false,t.id);
  assert.ok(lineMap.has(t.id));
  assert.equal(new Set(t.refs).size,t.refs.length,t.id);
  const sources=[...new Set(t.refs.map(id=>{
    const match=byId.get(id);assert.ok(match,t.id+' unknown '+id);
    return match.source;
  }))];
  return {id:t.id,refs:t.refs,sources,sourceLine:lineMap.get(t.id),
    state:sources.length>1?'hold_cross_source':'hold_exact_vehicle_and_rights'};
});
assert.equal(byId.size,161);
assert.equal(partNumbers.size,104);
assert.equal(triage.length,16);
assert.equal(triage.reduce((n,t)=>n+t.refs.length,0),49);
const summary={sha256:createHash('sha256').update(text).digest('hex'),
  parts:partNumbers.size,references:byId.size-partNumbers.size,locatorGroups:Object.keys(group).length,
  triage:triage.length,triageCrossSource:triage.filter(x=>x.sources.length>1).map(x=>x.id),triageLinks:49,group,publicRows:0};
console.log(JSON.stringify(process.argv.includes('--editorial-json')
  ?{archivedAt:path,summary,routeIndex:[...byId.values()],triage}
  :summary,null,2));
