import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const d=JSON.parse(readFileSync(new URL('./index.json',import.meta.url)));
const normal=s=>typeof s==='string'&&/^[\d \u00a0-]+$/.test(s)?s.replace(/[ \u00a0-]/g,''):'';
const part=s=>d.ids.find(x=>x.part===normal(s))??null;
const port=(s,n)=>d.ports.find(x=>x.part===normal(s)&&x.mark===n)??null;
assert.equal(new Set(d.ids.map(x=>x.part)).size,18);
assert.equal(d.ids.filter(x=>x.nla).length,12);
assert.equal(new Set(d.ports.map(x=>x.part+'/'+x.mark)).size,82);
assert.equal(d.ports.filter(x=>x.tubeSizeForUser===null).length,32);
for(const x of d.ids){
 assert.equal(part(x.part),x);
 assert.equal(part(x.part.slice(0,3)+' '+x.part.slice(3,6)+' '+x.part.slice(6)),x);
 assert.equal(part(x.part.slice(0,-1)),null);
 assert.ok(d.urls[x.source]);
}
for(const x of d.ports){
 assert.equal(port(x.part,x.mark),x);
 assert.ok(d.urls[x.roleSource]&&part(x.part));
 if(x.mark==='21'||x.mark==='22')assert.equal(x.tubeSizeForUser,null);
}
assert.equal(part('338071161').listedVoltage,12);
assert.equal(part('338071121').rtr,'absent-by-manual');
assert.equal(part('338071111').listedVoltage,null);
assert.equal(port('338061201','22'),null);
assert.equal(port('338061201','21').role,'suspension-bellows');
assert.equal(port('338071131','12').role,'levelling-valve');
assert.equal(part('352080001'),null);
assert.equal(part('338051101'),null);
assert.equal(part('950338036'),null);
console.log('PASS COLAS+ exact variants, port roles and held dimensions');
