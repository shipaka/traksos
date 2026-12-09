import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('modern Hino retains 45 scoped candidate identities and evidence',()=>{
 const names=["hino-dcu-oem-corrections-20261207.json","hino-modern-oem-corrections-20261207.json","hino-vcs-hybrid-dcu-20261207.json"],packages=new Map(names.map(n=>[n,read('../data/dtc-candidates/'+n)])),sources=names.map(n=>JSON.parse(packages.get(n)!));
 for(const [i,n] of names.entries()){
  const p=inspectIntake(packages.get(n)!);assert.equal(p.received,[31,7,7][i]);assert.equal(p.uniqueIdentities,p.received);assert.equal(p.duplicateRows,0);assert.deepEqual(p.conflictingIdentities,[]);
  assert.ok(sources[i].records.every((r:any)=>r.evidence==='candidate'&&['candidate_html_transcription','candidate_visual_source'].includes(r.source_evidence)));
 }
 const packet=JSON.parse(read('../data/dtc-editorial/hino-modern-dcu-vcs-cards.json')),prepared=prepareEditorialPacket(packet,packages);
 assert.equal(prepared.length,45);assert.equal(new Set(prepared.map(r=>r.canonicalId)).size,45);
 assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 for(const [i,r] of sources.flatMap(s=>s.records).entries()){
  const c=packet.cards[i];assert.equal(c.code,r.code);assert.equal(c.ecu,r.ecu);assert.equal(c.variant,r.variant.toUpperCase());assert.equal(c.expectedDescription,r.description);assert.equal(c.sourceUrl,r.source);assert.equal(c.editorial.sourceLocator,r.locator);
  assert.equal(c.editorial.en.scope.includes('HTML transcription'),r.source_evidence==='candidate_html_transcription');
  assert.equal(c.editorial.en.meaning.includes('P204F'),r.associated_engine_code==='P204F');
  for(const l of [c.editorial.ru,c.editorial.en]){assert.equal(l.location,null);assert.equal(l.measurements,null);assert.equal(l.wiring,null);}
 }
 assert.equal(packet.cards.filter((r:any)=>r.code==='P204B').length,2);
 assert.ok(!packet.cards.some((r:any)=>['P204F','P20EF'].includes(r.code)));
 assert.match(packet.cards.find((r:any)=>r.code==='P0A78').editorial.en.checks,/qualified high-voltage technician/);
 assert.match(packet.cards.find((r:any)=>r.code==='P24FE').editorial.en.meaning,/Other causes possible/);
 assert.match(read('../data/dtc-editorial/illustrations/hino-modern-dcu-vcs.svg'),/^<svg /);
 const changed=structuredClone(packet);changed.cards[0].expectedDescription+=' changed';
 assert.throws(()=>prepareEditorialPacket(changed,packages),/Source row changed/);
});
