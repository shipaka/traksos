import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('N04C 2007/2009 retains 88 OEM identities and source restrictions',()=>{
 const name='hino-n04c-2007-2009-20261207.json',raw=read('../data/dtc-candidates/'+name);
 const source=JSON.parse(raw).records,pack=inspectIntake(raw);
 assert.equal(pack.received,88);assert.equal(pack.uniqueIdentities,88);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 const packet=JSON.parse(read('../data/dtc-editorial/hino-n04c-0709-cards.json'));
 const prepared=prepareEditorialPacket(packet,new Map([[name,raw]]));
 assert.equal(prepared.length,88);assert.equal(new Set(prepared.map(r=>r.canonicalId)).size,88);
 assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 assert.deepEqual(packet.cards.map((r:any)=>r.code),source.map((r:any)=>r.code));
 const find=(code:string)=>packet.cards.find((r:any)=>r.code===code);
 assert.match(find('P0116').editorial.ru.meaning,/Застывшее высокое показание/);
 assert.match(find('P0116').editorial.en.meaning,/175800-865#/);
 assert.match(find('P0106').editorial.ru.scope,/175800-799#/);
 assert.match(find('P0340').editorial.en.meaning,/both CKP and CMP/);
 assert.match(find('P0405').editorial.en.meaning,/no universal MIL/);
 assert.match(find('P1426').editorial.ru.checks,/не переставлять наугад/);
 assert.match(find('U0293').editorial.en.checks,/high-voltage/);
 for(const [i,card] of packet.cards.entries()){
  const row=source[i];assert.equal(card.expectedDescription,row.description);assert.equal(card.sourceUrl,row.source);assert.equal(card.editorial.sourceLocator,row.locator);
  assert.ok(card.editorial.ru.scope.includes(String(row.monitor_alias)));assert.ok(card.editorial.en.scope.includes(String(row.detection_trip)));
  for(const series of row.ecu_series_restriction??[]){assert.ok(card.editorial.ru.scope.includes(series));assert.ok(card.editorial.en.scope.includes(series));}
  for(const l of [card.editorial.ru,card.editorial.en]){assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);assert.ok(l.illustrations.startsWith('illustrations/hino-n04c-0709.svg'));}
 }
 assert.match(read('../data/dtc-editorial/illustrations/hino-n04c-0709.svg'),/^<svg /);
 const changed=structuredClone(packet);changed.cards[0].expectedDescription+=' changed';
 assert.throws(()=>prepareEditorialPacket(changed,new Map([[name,raw]])),/Source row changed/);
});
