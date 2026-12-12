import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const d=JSON.parse(readFileSync(new URL('./index.json',import.meta.url)));
const key=s=>typeof s==='string'&&/^[A-Za-z0-9 \u00a0-]+$/.test(s)?s.toUpperCase().replace(/[ \u00a0-]/g,''):'';
const find=(s,f)=>d.ids.find(x=>x.part===key(s)&&(!f||f===x.family))??null;
const role=(p,n)=>{const a=find(p,'EU III');return a&&d.families.some(x=>x.series===a.series)?d.portKeys[n]??null:null};
assert.equal(new Set(d.ids.map(x=>x.part)).size,35);
assert.equal(d.ids.filter(p=>p.family==='EU I').length,19);
assert.equal(d.ids.filter(p=>p.catalogueStatus==='NLA').length,28);
assert.equal(d.ids.filter(p=>p.catalogueNote==='not-adjusted-marked').length,3);
for(const a of d.ids){
 assert.equal(find(a.part,a.family),a);
 assert.equal(find(a.part.slice(0,3)+' '+a.part.slice(3,6)+' '+a.part.slice(6).toLowerCase()),a);
 assert.equal(find(a.part.slice(0,6)),null);
 assert.equal(find(a.part,'NA III'),null);
 assert.ok(d.sources[a.locator]);
}
for(const a of d.families){
 for(const p of d.ids.filter(x=>x.series===a.series))for(const n of Object.keys(d.portKeys))assert.equal(role(p.part,n),d.portKeys[n]);
}
assert.equal(find('352 051 140'),null);
assert.equal(find('352 051 І40'),null);
assert.equal(find('90555288'),null);
assert.equal(role('352 028 001','23'),null);
assert.equal(role('352 049 100','22.1'),null);
assert.notEqual(role('352 049 100','22'),role('352 049 100','23'));
console.log('PASS EU ILAS exact parts, catalogue flags, port labels and routing');
