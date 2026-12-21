import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {cards,hold,src}=JSON.parse(readFileSync(new URL('./index.json',import.meta.url)));
const by=new Map(cards.map(x=>[x.code,x])), marker=(c,n)=>c.ports.find(p=>p.port===n)?.meaning;
assert.equal(cards.length,25);assert.equal(by.size,25);assert.equal(cards.reduce((n,x)=>n+x.ports.length,0),151);
assert.deepEqual(['trcm_plus','tem','tem_plus'].map(f=>cards.filter(x=>x.family===f).length),[8,6,11]);
for(const c of cards){
 assert.equal(by.get(c.code.match(/.{3}/g).join(' - ').replace(/[\s-]/g,'')),c);
 assert.ok(new URL(src[c.source]).hostname==='www.haldex.com');
 assert.equal(new Set(c.ports.map(p=>p.port)).size,c.ports.length);
 if(c.family==='trcm_plus'){assert.equal(marker(c,'21'),'ebs_abs_delivery');assert.equal(!!marker(c,'23'),c.ppv);}
 if(c.family==='tem'){assert.equal(marker(c,'2'),'plugged_as_catalogued');assert.notEqual(marker(c,'21'),'spring_brake_delivery');assert.notEqual(marker(c,'21'),'ebs_abs_delivery');}
 if(c.family==='tem_plus'){assert.equal(marker(c,'21'),'spring_brake_delivery');assert.equal(!!marker(c,'23'),c.ppv);assert.equal(!!marker(c,'22'),c.ftv);}
}
assert.equal(cards.filter(x=>x.catalogueXref).length,7);
assert.equal(by.get('352067621').ppv,false);assert.equal(by.get('352067601').ppv,true);
assert.equal(by.get('352075031').knobCount,1);assert.equal(by.get('352075051').knobCount,1);
assert.ok(by.has('352082002'));assert.ok(!by.has('352082001'));assert.equal(hold.length,3);
console.log('PASS 25 article keys, 151 bounded port marks, 7 catalogue references, 3 editorial holds');
