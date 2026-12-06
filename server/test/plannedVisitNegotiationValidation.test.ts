import test from 'node:test';
import assert from 'node:assert/strict';
import {checkAction,checkCandidates,checkNegotiationPage,selectionSpan,localMoscow} from '../../web/src/screens/plannedVisitNegotiationValidation.ts';
const id='00000000-0000-4000-8000-000000000001',intentId='00000000-0000-4000-8000-000000000002',performerId='00000000-0000-4000-8000-000000000003';
const startsAt='2099-12-07T08:00:00.000Z',endsAt='2099-12-07T10:00:00.000Z';
const row={kind:'planned_negotiation',id,intentId,performerId,status:'selected',version:2,startsAt,endsAt,requestedStartsAt:startsAt,requestedEndsAt:endsAt,bookingConfirmed:false,orderCreated:false};
const page={kind:'planned_negotiations',page:1,pageSize:30,hasMore:false,items:[{...row,side:'owner',performerId,service:'diag'}]};
const candidate={id:performerId,name:'Мастер',kind:'master',favorite:true};
const list={kind:'planned_known_candidates',intentId,items:[candidate],truncated:false,availabilityVerified:false};
test('negotiation projection rejects wrong side, duplicates and fabricated booking',()=>{
  assert.equal(checkNegotiationPage(page,1,'owner').items.length,1);
  assert.throws(()=>checkNegotiationPage(page,1,'performer'));
  assert.throws(()=>checkNegotiationPage({...page,items:[page.items[0],page.items[0]]},1,'owner'));
  assert.throws(()=>checkNegotiationPage({...page,items:[{...page.items[0],bookingConfirmed:true}]},1,'owner'));
});
test('candidate list is tied to intent and never claims verified availability',()=>{
  assert.equal(checkCandidates(list,intentId).items.length,1);
  assert.throws(()=>checkCandidates(list,id));
  assert.throws(()=>checkCandidates({...list,availabilityVerified:true},intentId));
  assert.throws(()=>checkCandidates({...list,items:[candidate,candidate]},intentId));
});
test('selection accepts exact revision and exact UTC interval only',()=>{
  const expected={id,intentId,performerId,version:1,status:'selected' as const,startsAt,endsAt};
  assert.equal(checkAction(row,expected).version,2);
  assert.throws(()=>checkAction({...row,version:3},expected));
  assert.throws(()=>checkAction({...row,startsAt:'2099-12-07T09:00:00.000Z'},expected));
});
test('Moscow input round trip rejects past and invalid spans',()=>{
  assert.equal(localMoscow(startsAt),'2099-12-07T11:00');
  assert.deepEqual(selectionSpan('2099-12-07T11:00','2099-12-07T13:00',0),{startsAt,endsAt});
  assert.equal(selectionSpan('2099-12-07T11:00','2099-12-07T10:00',0),null);
  assert.equal(selectionSpan('2099-12-07T11:00','2099-12-07T13:00',Date.parse(startsAt)),null);
});
