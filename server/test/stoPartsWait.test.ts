import test from 'node:test';
import assert from 'node:assert/strict';
import {currentWaitState,parseWaitDetails,waitDuration} from '../src/domain/stoPartsWait.ts';
const id='00000000-0000-4000-8000-000000000001';
const details={intervalId:id,requestId:id,expectedRevision:0,reason:'delivery',forecastAt:null};
test('existing waiting status without capture is unknown, not zero',()=>{
  assert.equal(currentWaitState('waiting_part',0),'unknown');
  assert.equal(currentWaitState('waiting_part',1),'recorded');
  assert.equal(currentWaitState('in_work',0),'not_waiting');
  assert.throws(()=>currentWaitState('ready',1));
  assert.throws(()=>currentWaitState('waiting_part',2));
});
test('duration counts observed waiting only, rejects corrupt timestamps',()=>{
  const a=new Date('2026-12-01T10:00:00.000Z'),b=new Date('2026-12-01T11:00:00.000Z'),now=new Date('2026-12-01T13:00:00.000Z');
  assert.equal(waitDuration(a,b,now),3600000);
  assert.equal(waitDuration(a,null,now),10800000);
  assert.throws(()=>waitDuration(b,a,now));
  assert.throws(()=>waitDuration(a,now,b));
});
test('strict revision, retry and reason contract; forecast can be unknown',()=>{
  assert.deepEqual(parseWaitDetails(details),details);
  assert.equal(parseWaitDetails({...details,forecastAt:'2026-12-02T12:00:00.000Z'}).forecastAt,'2026-12-02T12:00:00.000Z');
  for(const p of [{...details,actorId:id},{...details,expectedRevision:-1},{...details,expectedRevision:1.5},
    {...details,reason:'guaranteed'},{...details,forecastAt:'tomorrow'},{...details,intervalId:'other'}])
    assert.throws(()=>parseWaitDetails(p));
});
