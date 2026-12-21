import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {current,archiveOnly,identicalPartInArchive,hold,source,boundaries}=JSON.parse(readFileSync(new URL('./index.json',import.meta.url)));
const all=[...current,...archiveOnly], by=new Map(all.map(x=>[x.code,x]));
assert.equal(by.size,46);assert.equal(all.length,46);
assert.equal(current.filter(x=>x.branched==='dual').length,22);
assert.equal(current.filter(x=>x.branched==='single').length,14);
assert.equal(current.filter(x=>x.nla).length,23);
assert.equal(current.reduce((n,x)=>n+x.ports.length,0),198);
assert.equal(current.filter(x=>x.ports.includes('13-4')).length,10);
for(const c of current){
 assert.match(source[c.source],/^https:\/\/www\.haldex\.com\//);
 assert.equal(by.get(c.code.match(/.{3}/g).join(' - ').replace(/[\s-]/g,'')),c);
 assert.equal(c.vin,null);assert.ok([1,2].includes(c.handlePosition));
 assert.equal(new Set(c.ports).size,c.ports.length);
 assert.ok(c.ports.includes('22')&&c.ports.includes('3'));
 if(c.branched==='single'){assert.deepEqual(c.catalogueMarksMissing,['21']);assert.ok(!c.ports.includes('21')&&!c.ports.includes('11'));}
 else{assert.ok(c.ports.includes('21')&&c.ports.includes('11'));assert.deepEqual(c.catalogueMarksMissing,[]);}
}
for(const c of archiveOnly){assert.equal(c.nla,null);assert.equal(c.matchPolicy,'exact_archival_not_replacement');}
assert.equal(archiveOnly.length,10);
assert.equal(identicalPartInArchive.length,4);for(const n of identicalPartInArchive)assert.ok(current.some(x=>x.code===n));
for(const a of hold){assert.notEqual(by.get(a.code),by.get(a.neighbor));assert.equal(by.get(a.code).nla,null);}
assert.equal(boundaries.forcedReplacement,false);assert.equal(by.get('338057'),undefined);
console.log('PASS 46 unique article keys, 36 catalogue, 10 archive, 198 port labels');
