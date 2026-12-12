import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const x=JSON.parse(readFileSync(new URL('./index.json',import.meta.url),'utf8'));
const svg=readFileSync(new URL('./routing.svg',import.meta.url),'utf8');
const {sources,rows,refs,holds,stats}=x, byId=new Map(rows.map(r=>[r.id,r]));
assert.equal(x.status,'editorial_draft');
assert.equal(x.apkInclusion,false);assert.equal(x.publication,false);assert.equal(x.vehicleFitment,false);
assert.equal(byId.size,48);assert.equal(rows.length,48);assert.equal(stats.identities,rows.length);
assert.equal(rows.reduce((n,r)=>n+r.ports.length,0),100);
assert.equal(refs.length,11);assert.equal(holds.length,7);
for(const r of rows){
 assert.match(r.id,/^[0-9]{9}$/);assert.ok(r.group in x.navigation.groups);
 for(const key of r.origin)assert.ok(sources[key]);
 assert.equal(new Set(r.ports.map(p=>p.number)).size,r.ports.length);
 for(const p of r.ports){assert.ok(sources[p.source]);assert.ok(p.count>0);}
 assert.ok(!('maxWorkingPressure' in r.info),'never propagate generic pressure');
}
for(const edge of refs){
 assert.ok(byId.has(edge.from)&&byId.has(edge.to)&&sources[edge.source]);assert.equal(edge.inferFitment,false);
}
for(const h of holds){
 assert.ok(byId.has(h.id));assert.equal(h.displayValue,null);
 for(const v of h.records)assert.ok(sources[v.source]);
}
const find=(id,n)=>byId.get(id).ports.find(p=>p.number===n);
assert.deepEqual(['314012104','314013012','314014012'].map(id=>byId.get(id).info.backflow),['none','allowed','limited']);
assert.deepEqual(['314014003','314014008','314110001'].map(id=>byId.get(id).info.catalogueOpeningBar),[null,null,null]);
assert.equal(byId.get('314110001').ports.length,0);
assert.equal(byId.get('314014013').info.catalogueClosingBar,null);
assert.equal(find('356022011','3'),undefined);
assert.equal(find('356022021','2').thread,'1/4–18 NPTF');
assert.equal(find('356023031','2').count,2);
assert.equal(find('356022031','2').count,4);
assert.equal(find('350037211','1').count,2);
assert.equal(find('350037211','11'),undefined);
assert.equal(byId.get('350036211').info.dcvExact,null);
assert.equal(byId.get('333007001').ports.length,0);
assert.equal(byId.get('314001001').group,'one_way');
assert.ok(!byId.has('352046001'));
assert.match(svg,/viewBox="0 0 360 480"/);assert.match(svg,/aria-labelledby="title desc"/);
assert.ok(!/<image\b|<script\b|href=/.test(svg));
console.log('PASS 48 identities / 100 marking entries / 11 references / 7 controlled holds');
