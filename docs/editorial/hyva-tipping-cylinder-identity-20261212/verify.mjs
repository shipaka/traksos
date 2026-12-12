import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const x=JSON.parse(readFileSync(new URL('./index.json',import.meta.url),'utf8'));
assert.equal(x.state,'review_only_no_import');
assert.equal(x.rows.length,102);
assert.equal(x.routes.length,x.rows.length);
const seen=new Set(), display=new Map();
for(const rec of x.rows){
 assert.match(rec.part,/^\d{8}[A-Z]?$/);assert.ok(!seen.has(rec.part));seen.add(rec.part);
 assert.ok(rec.source_pdf_page>=14&&rec.source_pdf_page<=18);
 assert.ok(x.groups[rec.family]);assert.equal(rec.source_pdf_page,x.groups[rec.family].page);
 assert.ok(Object.values(rec.fields).every(n=>Number.isFinite(n)&&n>0));
 if(rec.marking){assert.ok(!display.has(rec.marking));display.set(rec.marking,rec.part);}
 if(rec.hints.marking_on_review||rec.hints.catalogue_family_text_on_review)assert.equal(rec.marking,null);
}
for(const r of x.routes){
 assert.ok(seen.has(r.part));assert.equal(r.web.at(-1),r.part);assert.equal(r.mini.at(-1),r.part);
 assert.equal(r.dtc,null);assert.equal(r.year,null);assert.equal(r.vehicle,null);
 assert.equal(r.lookup[0],r.part);for (const s of r.lookup.slice(1))assert.equal(display.get(s),r.part);
}
const read=id=>x.rows.find(r=>r.part===id);
assert.equal(read('71404203').fields.pin_diameter_catalogue_mm,45);
assert.equal(read('73104021').fields.pin_size_field_catalogue_mm,50);
assert.equal(read('71424471').fields.pin_diameter_catalogue_mm,45);
assert.equal(read('73209014').fields.pin_size_field_catalogue_mm,50);
assert.equal(read('70545296').marking,null);
assert.equal(read('01509130').part,'01509130');
console.log(x.rows.length+' unique part numbers; '+x.routes.length+' route pairs; '+x.holds.length+' moderation groups');
