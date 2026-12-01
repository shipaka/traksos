import {test} from 'node:test';
import assert from 'node:assert/strict';
import {queueLinkObservation,restoreLinkQueue,linkView,pendingLinkObservation,
  confirmLinkObservation,type LinkScope,type LinkObservation} from '../../web/src/orderLinkObservation.ts';
const scope:LinkScope={actorId:'driver1',orderId:'order1',vehicleId:'truck1',authorityEpoch:'epoch1'};
const now=1_800_000_000_000;
const o:LinkObservation={id:'observation1',scope,reported:'weak',source:'manual_site_report',observedAt:now};
const fresh=()=>queueLinkObservation(o,scope,now);
test('explicit report remains pending until exact durable receipt',()=>{
  const q=fresh();
  assert.equal(linkView(q,scope,now),'pending');
  assert.deepEqual(pendingLinkObservation(q,scope,now),o);
  const c=confirmLinkObservation(q,scope,o,now+1000);
  assert.equal(linkView(c,scope,now+1000),'confirmed');
  assert.equal(pendingLinkObservation(c,scope,now+1000),null);
  assert.deepEqual(confirmLinkObservation(c,scope,o,now+2000),c);
});
test('late receipt for a different observation or amended payload never confirms',()=>{
  for(const other of [{...o,id:'another'},{...o,reported:'absent' as const},{...o,observedAt:now-1}])
    assert.equal(confirmLinkObservation(fresh(),scope,other,now+1),null);
});
test('session, actor, vehicle and order boundaries survive restoration',()=>{
  for(const s of [{...scope,actorId:'driver2'},{...scope,vehicleId:'truck2'},
    {...scope,orderId:'order2'},{...scope,authorityEpoch:'epoch2'}]){
    assert.equal(restoreLinkQueue(fresh(),s,now),null);
    assert.equal(pendingLinkObservation(fresh(),s,now),null);
    assert.equal(confirmLinkObservation(fresh(),s,o,now),null);
  }
});
test('expired or future observation is never sent or presented as confirmed',()=>{
  const later=now+86400000;
  assert.equal(linkView(fresh(),scope,later),'expired');
  assert.equal(pendingLinkObservation(fresh(),scope,later),null);
  assert.equal(confirmLinkObservation(fresh(),scope,o,later),null);
  assert.equal(linkView(fresh(),scope,now-1),'unknown');
  assert.throws(()=>queueLinkObservation(o,scope,later));
});
test('malformed persistence and timestamps fail closed',()=>{
  for(const raw of [null,{}, {observation:o}, {observation:o,receipt:{confirmedAt:now-1}},
    {observation:o,receipt:{confirmedAt:now+1}},
    {observation:{...o,source:'api_timeout'},receipt:null}])
    assert.equal(restoreLinkQueue(raw,scope,now),null);
  assert.throws(()=>queueLinkObservation({...o,observedAt:NaN},scope,now));
});
test('serialize/restore does not retain extra fields or share input references',()=>{
  const raw={observation:{...o,scope:{...scope,token:'secret'},phone:'secret'},receipt:null,extra:'secret'};
  const restored=restoreLinkQueue(JSON.parse(JSON.stringify(raw)),scope,now);
  assert.deepEqual(restored,fresh());
  assert.equal(JSON.stringify(restored).includes('secret'),false);
  assert.notEqual(restored?.observation.scope,scope);
});
test('manual absent report is allowed; connectivity API events are not observations',()=>{
  assert.equal(queueLinkObservation({...o,reported:'absent'},scope,now).observation.reported,'absent');
  assert.throws(()=>queueLinkObservation({...o,source:'http_timeout'} as unknown as LinkObservation,scope,now));
});
