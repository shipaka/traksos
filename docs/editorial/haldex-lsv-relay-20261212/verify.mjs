import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const x=JSON.parse(readFileSync(new URL('./index.json',import.meta.url),'utf8'));
const svg=readFileSync(new URL('./routing.svg',import.meta.url),'utf8');
const {sources,rows,refs,holds,stats}=x, byId=new Map(rows.map(r=>[r.id,r]));
assert.equal(x.status,'editorial_draft');assert.equal(x.apkInclusion,false);assert.equal(x.publication,false);assert.equal(x.vehicleFitment,false);
assert.equal(byId.size,31);assert.equal(rows.length,31);
assert.equal(rows.reduce((n,r)=>n+r.fields.length,0),83);assert.equal(refs.length,24);assert.equal(holds.length,3);
assert.equal(stats.identities,rows.length);
for(const r of rows){
 assert.match(r.id,/^[0-9]{9}$/);assert.ok(r.group in x.navigation.groups);
 assert.equal(new Set(r.fields.map(f=>f.key)).size,r.fields.length);
 for(const f of r.fields)assert.ok(sources[f.source]);
}
const f=(id,key)=>byId.get(id).fields.find(a=>a.key===key)?.value;
const e=(id,to)=>refs.find(a=>a.from===id&&a.to===to);
for(const edge of refs){
 assert.ok(byId.has(edge.from));assert.ok(byId.has(edge.to)||edge.to in x.externalReferences||edge.to.startsWith('family:'));
 assert.ok(sources[edge.source]);assert.equal(edge.usableAsFitment,false);
}
assert.equal(new Set(refs.map(e=>[e.from,e.to,e.kind].join('|'))).size,refs.length);
for(const h of holds){
 assert.ok(byId.has(h.id));assert.equal(h.displayValue,null);assert.equal(f(h.id,h.field),undefined);
 for(const o of h.records)assert.ok(sources[o.source]);
}
assert.equal(f('601002021','listedCable'),'003038609');
assert.equal(f('601002071','listedCable'),'003634009');
assert.equal(f('601013041','port1Thread'),undefined);
assert.match(f('602005001','port41'),/M12/);assert.match(f('602005001','port42'),/M12/);
assert.equal(f('602006001','port41'),undefined);
assert.equal(f('355018011','port4Thread'),'M22×1.5');
assert.equal(f('355018071','port2Thread'),'M16×1.5');
assert.equal(f('355018071','port3'),undefined);
assert.deepEqual(f('980351014','constituents'),['351022001','602005001']);
assert.ok(e('980351014','351022001')&&e('980351014','602005001'));
assert.match(svg,/viewBox="0 0 360 486"/);assert.match(svg,/aria-labelledby="title desc"/);
assert.ok(!/<image\b|<script\b|href=/.test(svg));
console.log('PASS 31 identities / 83 sourced fields / 24 references / 3 holds');
