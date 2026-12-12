import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const x=JSON.parse(readFileSync(new URL('./index.json',import.meta.url),'utf8'));
assert.equal(x.state,'review_only_no_import');
const unique=new Map(x.rows.map(r=>[r.part,r]));
assert.equal(x.rows.length,93);assert.equal(unique.size,93);
assert.equal(x.routes.length,93);assert.equal(x.edges.length,48);assert.equal(x.held.length,2);
assert.equal(new Set(x.routes.map(r=>r.id)).size,93);
for(const r of x.routes){
 assert.match(r.part,/^\d{8,9}[A-Z]?$/);assert.ok(unique.has(r.part));
 assert.equal(r.web.at(-1),r.part);assert.equal(r.mini.at(-1),r.part);
 assert.equal(r.dtc,null);assert.equal(r.vehicle,null);assert.equal(r.year,null);
 assert.equal(r.lookup[0],r.part);
}
for(const r of x.held)assert.ok(!unique.has(r.part)&&r.indexable===false);
for(const e of x.edges)assert.ok(unique.has(e.from)&&unique.has(e.to));
for(const [a,b] of [['14780358','14895926'],['14780351','14895923'],['14780352','14895924'],['14780353','14895925']]){
 assert.equal(unique.get(a).fields.catalogue_inner_length_mm,unique.get(b).fields.catalogue_inner_length_mm);
 assert.notEqual(unique.get(a).family,unique.get(b).family);
 assert.ok(!x.edges.some(e=>e.from==='14896992'&&e.to===b));
}
assert.deepEqual(x.edges.filter(e=>e.from==='14896992').map(e=>e.to).sort(),['14780351','14780352','14780353','14780358']);
assert.ok(x.edges.every(e=>e.to!=='14221620'||e.kind==='catalogue_conditional_mounting_option'));
console.log('93 exact orders, 93 paired paths, 48 sourced edges, 2 quarantined orders');
