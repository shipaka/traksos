import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeResources,moscowIso} from '../../web/src/screens/stoResourceWorkspaceView.ts';
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',other='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const snapshot={organizationId:id,centerId:other,periodId:id,asOf:'2026-12-01T10:00:00.000Z',canAutoBook:false,bays:[],workers:[],bookings:[],plans:[],assignments:[],jointPlans:[],schedules:[]};
test('resource data cannot switch organization or branch or imply automatic booking',()=>{
  assert.equal(decodeResources(snapshot,id,other).periodId,id);
  assert.throws(()=>decodeResources(snapshot,id,id));
  assert.throws(()=>decodeResources({...snapshot,canAutoBook:true},id,other));
});
test('unknown worker membership remains redacted and invalid foreign worker is rejected',()=>{
  const a={id,bookingId:id,kind:'electric',from:snapshot.asOf,until:'2026-12-01T11:00:00.000Z',workerId:null};
  assert.equal(decodeResources({...snapshot,assignments:[a]},id,other).assignments[0].workerId,null);
  assert.throws(()=>decodeResources({...snapshot,assignments:[{...a,workerId:other}]},id,other));
});
test('unknown observations and duplicate post IDs',()=>{
  const b={bayId:id,label:'Пост',observedAt:null,state:'unknown',plan:'none_recorded',observationId:null};
  assert.equal(decodeResources({...snapshot,bays:[b]},id,other).bays[0].state,'unknown');
  assert.throws(()=>decodeResources({...snapshot,bays:[b,b]},id,other));
  assert.equal(moscowIso('2026-12-02T00:00'),'2026-12-01T21:00:00.000Z');
});
