import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const x=JSON.parse(readFileSync(new URL('./index.json',import.meta.url)));
const p=new Map(x.parts.map(y=>[y.part,y]));
assert.equal(x.status,'editorial_draft_no_import');
assert.equal(p.size,x.parts.length);assert.equal(p.size,76);
const pageCounts={34:10,35:7,36:32,37:18,38:9};
for(const [page,n] of Object.entries(pageCounts))assert.equal(x.parts.filter(i=>i.page===+page).length,n);
for(const [id,a] of p){
  assert.match(id,/^[0-9]{8}[A-Z]?$/);
  assert(a.row>0&&a.table);
  assert(!Object.keys(a.facts).some(k=>k.includes('pressure')));
  if(a.family==='pressure-hose')assert.deepEqual(a.facts.end_codes,['00','00']);
}
for(const id of ['14750665H','14750667H'])assert.equal(p.get(id).facts.pto_auto_disengagement_catalogue,null);
assert.deepEqual(x.exact_part_edges.map(e=>[e.from,e.to]),[['01332610','01331605']]);
assert.equal(x.hold[0].printed_reference,'01331630');assert(!p.has('01331630'));
assert(!x.exact_part_edges.some(e=>e.from==='01332635'));
assert.equal(p.get('14799025A').facts.d1_in,'1 1/4');
assert.equal(p.get('14799025A').facts.d4_mm,44);
const families=Object.fromEntries(Object.keys(x.families).map(f=>[f,x.parts.filter(z=>z.family===f).length]));
assert.deepEqual(families,x.families);
console.log('PASS: 76 identities, 5 pages, 1 exact edge and 1 held edge.');
