import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('A09C, hydraulic ABS and AISIN retain 120 distinct candidate identities and evidence',()=>{
 const names=["hino-a09c-2008-20261207.json","hino-abs-transmission-20261207.json"],packages=new Map(names.map(n=>[n,read('../data/dtc-candidates/'+n)])),sources=names.map(n=>JSON.parse(packages.get(n)!));
 for(const [i,n] of names.entries()){
  const p=inspectIntake(packages.get(n)!);assert.equal(p.received,i===0?72:48);assert.equal(p.uniqueIdentities,p.received);assert.equal(p.duplicateRows,0);assert.deepEqual(p.conflictingIdentities,[]);
  assert.ok(sources[i].records.every((r:any)=>r.evidence==='candidate'&&r.source_evidence==='candidate_html_transcription'));
 }
 const packet=JSON.parse(read('../data/dtc-editorial/hino-a09c-abs-at-cards.json')),prepared=prepareEditorialPacket(packet,packages);
 assert.equal(prepared.length,120);assert.equal(new Set(prepared.map(r=>r.canonicalId)).size,120);
 assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 for(const [i,r] of sources.flatMap(s=>s.records).entries()){
  const c=packet.cards[i];assert.equal(c.code,r.code);assert.equal(c.ecu,r.ecu);assert.equal(c.variant,r.variant.toUpperCase());assert.equal(c.expectedDescription,r.description);assert.equal(c.sourceUrl,r.source);assert.equal(c.editorial.sourceLocator,r.locator);
  assert.match(c.editorial.en.scope,/HTML transcription/);
  for(const l of [c.editorial.ru,c.editorial.en]){assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);}
 }
 assert.equal(sources[1].test_mode_observations.length,10);
 for(const h of sources[1].test_mode_observations)assert.ok(!packet.cards.some((c:any)=>c.ecu===h.ecu&&c.code===h.code&&c.variant===h.variant.toUpperCase()));
 assert.equal(packet.cards.filter((r:any)=>r.code==='P0501').length,2);
 for(const c of ['C1401','C1405'])assert.match(packet.cards.find((r:any)=>r.code===c).editorial.en.meaning,/Alias 31 is shared/);
 assert.match(packet.cards.find((r:any)=>r.code==='P0753').editorial.en.checks,/resistance values conflict/);
 assert.match(packet.cards.find((r:any)=>r.code==='U110A').editorial.en.meaning,/physical layer/);
 assert.match(read('../data/dtc-editorial/illustrations/hino-a09c-abs-at.svg'),/^<svg /);
 const changed=structuredClone(packet);changed.cards[0].expectedDescription+=' changed';
 assert.throws(()=>prepareEditorialPacket(changed,packages),/Source row changed/);
});
