import assert from 'node:assert/strict';
import {test} from 'node:test';
import {decodeEntranceAck,decodeEntranceMine,decodeEntranceQueue,parseEntranceFields} from '../../web/src/stoEntranceCorrectionView.ts';
const id='11111111-1111-4111-8111-111111111111';
const centerId='22222222-2222-4222-8222-222222222222';
const createdAt='2026-12-01T04:30:00Z';
const pending={id,centerId,status:'pending',createdAt,decidedAt:null};
const row={...pending,centerName:'СТО',base:{name:'СТО',address:'Адрес въезда',lat:59.9,lng:30.3},
  proposal:{point:{lat:59.91,lng:30.31},landmark:'Ворота',source:'site_visit',reference:'Осмотр въезда'},decision:null};
test('coordinates accept decimal commas but not partial, nonfinite or zero pair',()=>{
  assert.deepEqual(parseEntranceFields('59,93','30.3'),{lat:59.93,lng:30.3});
  assert.equal(parseEntranceFields('',''),null);
  for(const [a,b] of [['','30'],['NaN','30'],['91','30'],['0','0'],['59e0','30']])
    assert.equal(parseEntranceFields(a,b),undefined);
});
test('submission acknowledgement is bound to center and known state',()=>{
  assert.deepEqual(decodeEntranceAck(pending,centerId),pending);
  assert.equal(decodeEntranceAck(pending,id),null);
  assert.equal(decodeEntranceAck({...pending,status:'approved'},centerId),null);
  assert.equal(decodeEntranceAck({...pending,status:'untrusted'},centerId),null);
});
test('private history rejects mixed centers, duplicate ids and invalid payload',()=>{
  assert.deepEqual(decodeEntranceMine([pending],centerId),[pending]);
  assert.throws(()=>decodeEntranceMine([pending,pending],centerId));
  assert.throws(()=>decodeEntranceMine([{...pending,centerId:id}],centerId));
  assert.throws(()=>decodeEntranceMine({items:[pending]},centerId));
});
test('moderator queue accepts exact filter and cursor, rejects mismatches',()=>{
  assert.equal(decodeEntranceQueue({items:[row],next:null},'pending').items[0].id,id);
  assert.throws(()=>decodeEntranceQueue({items:[row],next:null},'approved'));
  assert.throws(()=>decodeEntranceQueue({items:[row],next:{id:centerId,createdAt}},'pending'));
  assert.throws(()=>decodeEntranceQueue({items:[{...row,proposal:{...row.proposal,source:'unknown'}}],next:null},'pending'));
});
test('history approved decision must contain checked point, explicit verification and note',()=>{
  const approved={...row,status:'approved',decidedAt:createdAt,decision:{decision:'approve',point:{lat:59.92,lng:30.32},source:'site_visit',reference:'Акт 123456',note:'Въезд проверен',confirmed:true}};
  assert.equal(decodeEntranceQueue({items:[approved],next:null},'approved').items[0].decision?.point?.lat,59.92);
  assert.throws(()=>decodeEntranceQueue({items:[{...approved,decision:{...approved.decision,confirmed:false}}],next:null},'approved'));
});
