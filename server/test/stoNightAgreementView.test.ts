import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeNight,localMoscowMs,nightActions} from '../../web/src/screens/stoNightAgreementView.ts';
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
