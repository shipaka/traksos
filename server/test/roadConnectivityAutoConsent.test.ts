import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNote} from '../../web/src/roadConnectivityNote.ts';
import {createRoadAutoConsent} from '../../web/src/roadConnectivityAutoConsent.ts';
const scope={accountId:'11111111-1111-4111-8111-111111111111',orderId:'22222222-2222-4222-8222-222222222222'};
const note=createNote(scope,'weak','33333333-3333-4333-8333-333333333333','2026-11-30T12:00:00.000Z');
test('no consent for absent or ineligible note',()=>{
  const consent=createRoadAutoConsent();
  assert.equal(consent.arm(null,true),false);
  assert.equal(consent.arm(note,false),false);
  assert.equal(consent.peek(),null);
});
test('one shot is consumed exactly once, including duplicate reconnects',()=>{
  const consent=createRoadAutoConsent();assert.equal(consent.arm(note,true),true);
  const ticket=consent.peek();assert.ok(ticket);
  const attempt=consent.take(ticket,{...note},true);assert.ok(attempt);
  assert.equal(consent.peek(),null);assert.equal(consent.take(ticket,note,true),null);
  assert.equal(attempt.signal.aborted,false);
  attempt.finish();assert.equal(consent.inFlight(),false);
});
test('changed note invalidates consent even with the same identifier',()=>{
  const consent=createRoadAutoConsent();consent.arm(note,true);
  const ticket=consent.peek();assert.ok(ticket);
  assert.equal(consent.take(ticket,{...note,observation:'none'},true),null);
  assert.equal(consent.peek(),null);
});
test('background revocation cannot be undone by stale reconnect or rearming',()=>{
  const consent=createRoadAutoConsent();consent.arm(note,true);
  const old=consent.peek();assert.ok(old);
  consent.revoke();consent.arm(note,true);
  const current=consent.peek();assert.ok(current);
  assert.notEqual(current,old);
  assert.equal(consent.take(old,note,true),null);
  assert.equal(consent.peek(),current);
});
test('background or policy revocation aborts an active attempt',()=>{
  const consent=createRoadAutoConsent();consent.arm(note,true);
  const ticket=consent.peek();assert.ok(ticket);
  const attempt=consent.take(ticket,note,true);assert.ok(attempt);
  assert.equal(consent.validate(note,false),false);
  assert.equal(attempt.signal.aborted,true);
  assert.equal(consent.inFlight(),false);
});
test('expiry and removal revoke outstanding consent before grant',()=>{
  for(const actual of [null,note]){
    const consent=createRoadAutoConsent();consent.arm(note,true);
    const ticket=consent.peek();assert.ok(ticket);
    assert.equal(consent.validate(actual,false),false);
    assert.equal(consent.take(ticket,note,true),null);
  }
});
test('old finish cannot clear a later active attempt',()=>{
  const consent=createRoadAutoConsent();consent.arm(note,true);
  const firstTicket=consent.peek();assert.ok(firstTicket);
  const first=consent.take(firstTicket,note,true);assert.ok(first);
  consent.arm(note,true);assert.equal(first.signal.aborted,true);
  const secondTicket=consent.peek();assert.ok(secondTicket);
  const second=consent.take(secondTicket,note,true);assert.ok(second);
  first.finish();assert.equal(consent.inFlight(),true);
  consent.revoke();assert.equal(second.signal.aborted,true);
});
test('consent snapshot cannot be mutated through source object',()=>{
  const original={...note};
  const consent=createRoadAutoConsent();consent.arm(original,true);
  const ticket=consent.peek();assert.ok(ticket);
  original.observation='restored';
  assert.equal(ticket.note.observation,'weak');
  assert.equal(consent.take(ticket,original,true),null);
});
