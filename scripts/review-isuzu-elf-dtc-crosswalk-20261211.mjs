// Archive-to-archive editorial consistency, never a scope/fitment or measurement export.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const root='mini-diagnostic/docs/research-data/';
const r5=root+'isuzu-elf-electrical-r5-20261207.json';
const r3=root+'isuzu-4jj1-e4-e5-r3-20261207.json';
function archive(path){
 const text=readFileSync(new URL('../'+path,import.meta.url),'utf8');
 const attest=createHash('sha256').update(text).digest('hex');
 const lines=new Map();
 for(const [i,line] of text.split('\n').entries()){
  const match=line.match(/^\s*"id":\s*"([^"]+)",?\s*$/)?.[1];
  if(match){assert.ok(!lines.has(match),path+' '+match);lines.set(match,i+1);}
 }
 return {data:JSON.parse(text),lines,attest};
}
const newer=archive(r5),older=archive(r3),a=newer.data,b=older.data;
assert.equal(a.publish,false);
assert.equal(a.prior_r3_head,'bee856b1426bd217647202dae52015ffc8c00c97');
const families={
 'air/boost':['map','baro'],
 'exhaust/monitoring':['egt','dpd_pressure'],
 'fuel/rail':['rail','pump','injector'],
 'engine/synchronization':['ckp','cmp'],
 'controls/pedal-and-air':['app','egr','throttle','idle_up'],
 'electrical/controller-and-supply':['ecu','supply'],
 'vehicle/platform-inputs':['speed','pto'],
};
const routes=new Map();
for(const [route,ids] of Object.entries(families))
 for(const id of ids){assert.ok(!routes.has(id));routes.set(id,route);}
const cards=new Map(a.cards.map(c=>[c.id,c]));
const oldRecords=new Map(b.records.map(record=>[record.id,record]));
const observations=new Set(a.measurements.map(x=>x.id));
const parts=new Set(a.parts.map(x=>x.id));
const cardObs=new Set(),cardParts=new Set();
assert.equal(cards.size,17);assert.equal(routes.size,17);
assert.equal(oldRecords.size,208);
assert.equal(observations.size,47);assert.equal(parts.size,16);
for(const c of a.cards){
 assert.equal(c.publish,false,c.id);assert.ok(routes.has(c.id),c.id);
 for(const id of c.measurements){assert.ok(observations.has(id),id);cardObs.add(id);}
 for(const id of c.parts){assert.ok(parts.has(id),id);cardParts.add(id);}
}
assert.equal(cardObs.size,47);assert.equal(cardParts.size,16);
const edges=new Set(),matches=new Map(),cardCounts=new Map(),byEdition={e4:0,e5:0};
const index=a.candidate_links.map(x=>{
 assert.equal(x.publish,false);
 assert.equal(x.status,'candidate_editorial_link_not_fitment');
 const c=cards.get(x.card_id),d=oldRecords.get(x.prior_record_id);
 assert.ok(c&&d&&older.lines.has(d.id)&&newer.lines.has(c.id),x.prior_record_id);
 const m=d.id.match(/^isuzu:4jj1:(e[45]):([A-Z0-9]+)$/);
 assert.ok(m&&m[2]===d.code&&c.related_code_candidates.includes(d.code),d.id);
 assert.equal(d.publish,false,d.id);
 const edge=c.id+'|'+d.id;assert.ok(!edges.has(edge),edge);edges.add(edge);
 byEdition[m[1]]++;
 matches.set(d.id,[...(matches.get(d.id)??[]),c.id]);
 cardCounts.set(c.id,1+(cardCounts.get(c.id)??0));
 return{nodeId:c.id,route:routes.get(c.id),edition:m[1],priorId:d.id,
  priorArchiveLine:older.lines.get(d.id),nodeArchiveLine:newer.lines.get(c.id),
  evidence:'editorial_only_not_fitment'};
});
const multiple=[...matches.entries()].filter(([,arr])=>arr.length>1);
assert.equal(index.length,139);
assert.equal(matches.size,133);
assert.deepEqual(byEdition,{e4:69,e5:70});
assert.equal(multiple.length,6);
const noLinks=a.cards.filter(c=>!cardCounts.has(c.id)).map(c=>c.id);
assert.deepEqual(noLinks,['idle_up']);
const summary={archives:{r5:newer.attest,r3:older.attest},nodes:cards.size,systemGroups:Object.keys(families).length,edges:index.length,
 distinctArchivedDtc:matches.size,archiveEntriesWithoutLink:oldRecords.size-matches.size,
 byEdition,multiple,noLinks,observationsHeld:cardObs.size,partsHeld:cardParts.size,publicRows:0};
console.log(JSON.stringify(process.argv.includes('--editorial-json')?{summary,r5,r3,index}:summary,null,2));
