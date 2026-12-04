import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectPerformerTracking,acceptPerformerLocationEvent} from '../../web/src/screens/performerTracking.ts';

const now=1_800_000_000_000;
const input={snapshot:{lat:59,lng:30},snapshotAt:now-1_000,live:null,performerId:'worker-a',destination:{lat:59.1,lng:30.1},consult:false,moving:true,synthetic:false,now};
test('fresh validated position has rough estimate; age alone removes it',()=>{
  assert.ok(projectPerformerTracking(input).estimate);
  const old=projectPerformerTracking({...input,now:now+120_001});
  assert.equal(old.fresh,false);
  assert.equal(old.estimate,null);
  assert.deepEqual(old.point,input.snapshot);
});
test('invalid coordinates, invalid time and unknown destination never produce ETA',()=>{
  for(const snapshot of [{lat:91,lng:30},{lat:59,lng:NaN}]) {
    const result=projectPerformerTracking({...input,snapshot});
    assert.equal(result.point,null);
    assert.equal(result.estimate,null);
  }
  for(const snapshotAt of [null,NaN,0,now+30_001]) assert.equal(projectPerformerTracking({...input,snapshotAt}).estimate,null);
  assert.equal(projectPerformerTracking({...input,destination:{lat:59,lng:181}}).estimate,null);
});
test('consultations, demo positions and stopped journeys cannot advertise ETA',()=>{
  for(const patch of [{consult:true},{synthetic:true},{moving:false}]) assert.equal(projectPerformerTracking({...input,...patch}).estimate,null);
  assert.equal(projectPerformerTracking({...input,consult:true}).point,null);
  assert.equal(projectPerformerTracking({...input,synthetic:true}).fresh,false);
});
test('newer server snapshot prevails over older receipt; valid newer event is selected',()=>{
  const older=projectPerformerTracking({...input,live:{lat:58,lng:29,at:now-2_000,performerId:'worker-a'}});
  assert.deepEqual(older.point,input.snapshot);
  const newer=projectPerformerTracking({...input,live:{lat:60,lng:31,at:now,performerId:'worker-a'}});
  assert.deepEqual(newer.point,{lat:60,lng:31});
  assert.equal(newer.at,now);
});
test('distance across the antimeridian uses shorter longitude interval',()=>{
  const result=projectPerformerTracking({...input,snapshot:{lat:65,lng:179.9},destination:{lat:65,lng:-179.9}});
  assert.ok(result.estimate);
  assert.ok(result.estimate.km>0 && result.estimate.km<20);
});

test('server event keeps committed timestamp, ignores old, legacy, malformed and other performers',()=>{
  const event={performerId:'worker-a',receivedAt:new Date(now-1000).toISOString(),lat:60,lng:31};
  const accepted=acceptPerformerLocationEvent(null,event,'worker-a',now);
  assert.ok(accepted);
  assert.equal(accepted.at,now-1000);
  for(const patch of [{performerId:'worker-b'},{receivedAt:undefined},{receivedAt:'bad'},{lat:91},
    {receivedAt:new Date(now-120001).toISOString()},{receivedAt:new Date(now+30001).toISOString()},
    {receivedAt:new Date(now-2000).toISOString()}]){
    assert.equal(acceptPerformerLocationEvent(accepted,{...event,...patch},'worker-a',now),accepted);
  }
  assert.equal(projectPerformerTracking({...input,performerId:'worker-b',live:accepted}).point?.lat,59);
  assert.equal(acceptPerformerLocationEvent(null,{lat:60,lng:31},'worker-a',now),null);
});
