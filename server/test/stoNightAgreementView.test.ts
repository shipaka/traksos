import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeNight,localMoscowMs,nightActions,nightDraft,nightReceiptMatches,sameNightVersion} from '../../web/src/screens/stoNightAgreementView.ts';
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',center='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const binding={bookingId:id,centerId:center,bookingRevision:'1',scheduleRevision:'1:v1'};
const now=Date.parse('2026-12-01T18:00:00Z');
const base={binding,party:'customer',policy:{startMinute:1320,endMinute:360,maxDurationMinutes:480},observedAtMs:now,canNegotiate:true,latestRevision:0,state:null,agreement:null};
test('empty scope and stale agreement redacted',()=>{
  assert.equal(nightActions(decodeNight(base,id,'customer')).propose,true);
  const stale={...base,latestRevision:4,state:'stale'};
  assert.equal(decodeNight(stale,id,'customer').agreement,null);
  assert.throws(()=>decodeNight({...stale,agreement:{}},id,'customer'));
  assert.throws(()=>decodeNight(base,id,'station'));
});
test('only opposite party may accept exact pending version',()=>{
  const agreement={...binding,revision:1,proposedBy:'station',proposedAtMs:now-60000,
    startMs:now+7200000,endMs:now+10800000,expiresMs:now+3600000,acceptedAtMs:null,withdrawnAtMs:null,withdrawnBy:null};
  const snapshot={...base,latestRevision:1,state:'pending',agreement};
  assert.equal(nightActions(decodeNight(snapshot,id,'customer')).accept,true);
  assert.equal(nightActions(decodeNight({...snapshot,party:'station'},id,'station')).accept,false);
  assert.throws(()=>decodeNight({...snapshot,observedAtMs:agreement.expiresMs},id,'customer'));
  assert.throws(()=>decodeNight({...snapshot,latestRevision:2},id,'customer'));
});
test('Moscow calendar date and crossing midnight',()=>{
  assert.equal(localMoscowMs('2026-12-02T00:15'),Date.parse('2026-12-01T21:15:00Z'));
  assert.throws(()=>localMoscowMs('2026-02-31T00:15'));
});

test('night draft validates policy, cross-midnight duration and expiry fields',()=>{
  const v=decodeNight({...base,policy:{...base.policy,maxDurationMinutes:120}},id,'customer');
  const draft=(a:string,b:string,e='2026-12-01T21:30')=>nightDraft(v,a,b,e);
  assert.equal(draft('2026-12-01T22:00','2026-12-02T00:00').valid,true);
  assert.equal(draft('2026-12-01T22:00','2026-12-02T00:30').duration,150);
  assert.match(draft('2026-12-01T22:00','2026-12-02T00:30').endError,/длительность/);
  assert.match(draft('2026-12-01T20:00','2026-12-01T21:00').endError,/окна|окно/);
  assert.match(draft('2026-12-01T22:00','2026-12-02T00:00','2026-12-01T22:01').expiryError,/начала/);
  assert.equal(draft('2026-12-01T22:00','2026-12-02T00:00','2026-12-01T22:00').valid,true);
  assert.equal(draft('2026-12-01T22:00','2026-12-02T00:00','2026-12-01T21:00').valid,false);
  assert.equal(nightDraft(v,'','','').valid,false);
});
test('withdrawal identity, exact receipt and version matching',()=>{
  const a={...binding,revision:1,proposedBy:'station',proposedAtMs:now-60000,
    startMs:now+7200000,endMs:now+10800000,expiresMs:now+3600000,acceptedAtMs:null,withdrawnAtMs:null,withdrawnBy:null};
  const v=decodeNight({...base,latestRevision:1,state:'pending',agreement:a},id,'customer');
  const accepted={...a,revision:2,acceptedAtMs:now};
  assert.equal(nightReceiptMatches({agreement:accepted,state:'confirmed'},v,'accept'),true);
  assert.equal(nightReceiptMatches({agreement:{...accepted,revision:3},state:'confirmed'},v,'accept'),false);
  assert.equal(nightReceiptMatches({agreement:{...accepted,endMs:a.endMs+60000},state:'confirmed'},v,'accept'),false);
  const withdrawn={...a,revision:2,withdrawnAtMs:now,withdrawnBy:'customer'};
  assert.equal(nightReceiptMatches({agreement:withdrawn,state:'withdrawn'},v,'withdraw'),true);
  const w=decodeNight({...base,latestRevision:2,state:'withdrawn',agreement:withdrawn},id,'customer');
  assert.equal(w.agreement?.withdrawnBy,'customer');
  assert.equal(sameNightVersion(v,w),false);
  assert.equal(sameNightVersion(v,{...v,observedAtMs:now+1000}),true);
  assert.equal(nightReceiptMatches({agreement:{...withdrawn,withdrawnBy:'station'},state:'withdrawn'},v,'withdraw'),false);
});
