import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const index=JSON.parse(readFileSync(new URL('./index.json',import.meta.url)));
const {cards,sources,held}=index, normal=s=>s.replace(/[\s-]/g,'');
const by=new Map(cards.map(x=>[x.partNumber,x]));
assert.equal(by.size,59); assert.equal(cards.length,59);
assert.equal(cards.filter(x=>x.nlaInCatalog).length,29);
assert.equal(cards.reduce((n,x)=>n+Object.keys(x.ports).length,0),261);
assert.deepEqual(['std','second','limiter'].map(f=>cards.filter(x=>x.family===f).length),[28,30,1]);
let absentCount=0;
for(const c of cards){
 assert.match(c.partNumber,/^612\d{6}$/);
 assert.equal(by.get(normal(c.partNumber.match(/.{3}/g).join(' - '))),c);
 assert.equal(c.vehicleApplication,'unconfirmed');assert.match(sources[c.indexSource],/^https:\/\/www\.haldex\.com\//);
 assert.equal(c.controlLocation!==null,c.family==='second');
 if(c.family==='second'){assert.match(c.controlLocation,/^[ab]$/);assert.equal(c.ports['4'],'second_height_control');}
 else assert.equal(c.ports['4'],undefined);
 for(const p of c.absentPorts){assert.ok(!Object.hasOwn(c.ports,p));absentCount++;}
 assert.ok(!Object.hasOwn(c.ports,'23'));
}
assert.equal(absentCount,6);
assert.deepEqual(by.get('612047002').absentPorts,['21']);
assert.deepEqual(by.get('612056011').absentPorts,['22']);
assert.deepEqual(by.get('612056021').absentPorts,[]);
assert.equal(by.get('612032001').family,'limiter');
assert.equal(by.get('612046211').controlLocation,'a');
assert.equal(by.get('612046212').controlLocation,'b');
assert.equal(by.get('612046'),undefined);
assert.equal(held.length,1);assert.equal(held[0].port,'23');
console.log('PASS: 59 exact keys, 29 NLA markings, 261 bounded links, 6 absent outlets, 1 held label');
