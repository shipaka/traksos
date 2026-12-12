import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const d=JSON.parse(readFileSync(new URL('./index.json',import.meta.url)));
const part=s=>typeof s==='string'&&/^[\d \u00a0-]+$/.test(s)?s.replace(/[ \u00a0-]/g,''):'';
const find=(s,f)=>d.ids.find(x=>x.part===part(s)&&(!f||x.family===f))??null;
const role=(s,p,f)=>{const row=find(s,f);return row?d.ports.find(x=>x.part===row.part&&x.mark===p)?.role??null:null};
assert.equal(d.ids.length,16);
assert.equal(d.ports.length,52);
assert.equal(d.replacement.length,13);
assert.equal(new Set(d.ids.map(x=>x.part)).size,d.ids.length);
assert.equal(new Set(d.ports.map(x=>x.part+'/'+x.mark)).size,d.ports.length);
for(const x of d.ids){
 assert.equal(find(x.part),x);
 assert.equal(find(x.part.slice(0,3)+' '+x.part.slice(3)),x);
 assert.equal(find(x.part,'other'),null);
 assert.equal(find(x.part.slice(0,-1)),null);
 assert.ok(d.sources[x.source]);
}
for(const x of d.ports){
 assert.equal(role(x.part,x.mark),x.role);
 assert.equal(role(x.part,x.mark,'other'),null);
 assert.ok(d.portRoles[x.role]&&d.sources[x.source]);
}
for(const x of d.replacement){
 assert.equal(find(x.newPart)?.family,'EU EP');
 assert.notEqual(x.oldPart,x.newPart);
 assert.ok(d.sources[x.source]);
}
for(const [n,p,r] of [['352080011','1.2',null],['352080021','1.2','supply'],['90555326','22','lift'],['90555288','22','support'],['90555288','23','lift'],['352080001','22',null],['352094201','22.1',null]])assert.equal(role(n,p),r);
assert.equal(role('352080001',22.1),null);
assert.ok(d.holds.every(x=>x.publicValue===null));
assert.ok(d.replacement.every(x=>x.newPart!=='352094002'));
console.log('PASS Haldex ILAS identity, exact ports, substitution and moderation guard');
