import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const x=JSON.parse(readFileSync(new URL('./index.json',import.meta.url)));
const ids=new Set(x.parts.map(t=>t.part));
const held=new Set(x.hold_identity.map(t=>t.part));
const options=new Map(x.gearbox_catalogue_options.map(t=>[t.id,t]));
const roles=['pto','rear_pto','side_pto','mount_kit','quill_shaft'];
const rel=x.relations;
assert.equal(x.status,'editorial_draft_no_import');
assert.equal(ids.size,x.parts.length);assert.equal(ids.size,62);
assert.equal(held.size,11);assert.equal(options.size,24);assert.equal(rel.length,66);
assert.equal(new Set(rel.map(r=>[r.from,r.to,r.role].join('|'))).size,rel.length);
for(const id of [...ids,...held])assert.match(id,/^[0-9]{8,9}[A-Z]?$/);
for(const id of held)assert(!ids.has(id));
for(const part of x.parts)assert(!Object.keys(part).some(k=>/pressure|rotation/.test(k)));
for(const r of rel){
  assert(ids.has(r.to));
  if(options.has(r.from))assert.equal(options.get(r.from)[r.role],r.to);
  else assert.deepEqual([r.from,r.to,r.role],['14600100','14562325','catalogue_exact_pump_for_seal']);
}
for(const opt of options.values())for(const k of roles)if(opt[k])
  assert(rel.some(r=>r.from===opt.id&&r.to===opt[k]&&r.role===k));
assert(!options.get('zf-09').catalogue_quill_mm);
assert(!options.has('scania-04'));
console.log('PASS: 62 part IDs, 24 options, 66 links, 11 held IDs');
