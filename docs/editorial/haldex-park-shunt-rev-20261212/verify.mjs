import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const data=JSON.parse(readFileSync(new URL('./index.json',import.meta.url),'utf8'));
const svg=readFileSync(new URL('./routing.svg',import.meta.url),'utf8');
const {rows, edges, holds, sources, stats}=data;
const byId=new Map(rows.map(r=>[r.id,r]));
assert.equal(byId.size,30);
assert.equal(data.status,'editorial_draft');
assert.equal(data.publication,false);
assert.equal(data.apkInclusion,false);
assert.equal(data.navigation.vinFitment,false);
assert.equal(stats.markings,61);
assert.equal(rows.reduce((n,r)=>n+r.ports.length,0),61);
assert.equal(edges.length,21);
assert.equal(holds.length,2);
assert.equal(rows.filter(r=>r.group==='rev_archive').length,6);
assert.equal(rows.filter(r=>r.attributes.nla===true).length,8);
for(const row of rows){
 assert.match(row.id,/^[0-9]{9}$/);
 assert.ok(row.group in data.navigation.groups);
 for(const s of row.source)assert.ok(sources[s]);
 assert.equal(new Set(row.ports.map(p=>p.number)).size,row.ports.length);
 for(const p of row.ports)assert.ok(sources[p.source]);
 if(row.group==='rev'){
  assert.deepEqual(row.ports.map(p=>p.number),['1','2','4','2-1']);
  assert.ok(!row.ports.some(p=>p.number==='21'||p.number==='4-2'));
 }
 if(row.group==='rev_archive')assert.equal(row.ports.length,0);
}
assert.equal(byId.get('352046001').attributes.port21,'explicitly_absent');
assert.equal(byId.get('352046001').attributes.emergency,'integrated_spring_brakes');
assert.equal(byId.get('352045001').attributes.checkValve,'at_port_11');
assert.ok(!edges.some(e=>e.from==='352046001'));
assert.ok(!byId.has('352046011'));
assert.equal(byId.get('351008122').attributes.cataloguePredominanceBar,0);
assert.equal(byId.get('351033001').attributes.cataloguePredominanceBar,null);
assert.equal(byId.get('351008022').attributes.port4Thread,'M22×1.5');
assert.equal(byId.get('351008122').attributes.port4Thread,'M16×1.5');
assert.equal(new Set(edges.map(e=>[e.from,e.to,e.relation].join('|'))).size,edges.length);
for(const e of edges){
 assert.ok(byId.has(e.from));
 assert.ok(byId.has(e.to)||e.to==='family:rev');
 assert.equal(e.usableAsFitment,false);
 assert.ok(sources[e.source]);
}
for(const h of holds){
 assert.equal(byId.get(h.id).attributes.reviewStatus,'hold_rev_identity_conflict');
 assert.ok(!edges.some(e=>e.from===h.id&&e.relation==='catalogue_assembly_rev'));
 assert.equal(new Set(h.alternatives.map(a=>a.id)).size,2);
 for(const a of h.alternatives)assert.ok(byId.has(a.id)&&sources[a.source]);
}
assert.match(svg,/viewBox="0 0 360 514"/);
assert.match(svg,/aria-labelledby="title desc"/);
assert.ok(!/<image\b|<script\b|href=/.test(svg));
console.log('PASS 30 exact identities, 61 marking entries, 21 cross-references, 2 holds; no VIN/replacement fallback');
