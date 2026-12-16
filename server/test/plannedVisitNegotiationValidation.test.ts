import test from 'node:test';
import assert from 'node:assert/strict';
import {checkAction,checkCandidates,checkNegotiationPage,selectionSpan,localMoscow,checkInvitation,selectionIssue,negotiationTimeLabel,checkPlannedTime,planningDeadlineLabel} from '../../web/src/screens/plannedVisitNegotiationValidation.ts';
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

test('new invitation receipt must match participant and pending stage',()=>{
 const proposed={...row,status:'proposed',version:1};
 assert.equal(checkInvitation(proposed,{intentId,performerId}).status,'proposed');
 assert.throws(()=>checkInvitation({...proposed,status:'cancelled'},{intentId,performerId}));
 assert.throws(()=>checkInvitation(row,{intentId,performerId}));
 assert.throws(()=>checkInvitation(proposed,{intentId:id,performerId}));
});
test('time validation distinguishes past, reversed and overlong intervals',()=>{
 assert.match(selectionIssue('2099-12-07T11:00','2099-12-07T10:00',0)??'',/позже/);
 assert.match(selectionIssue('2099-12-07T11:00','2099-12-09T12:00',0)??'',/48/);
 assert.match(selectionIssue('2099-12-07T11:00','2099-12-07T13:00',Date.parse(startsAt))??'',/истёк/);
 assert.equal(selectionIssue('2099-12-07T11:00','2099-12-07T13:00',0),null);
});
test('unanswered and cancelled negotiations do not imply a counteroffer',()=>{
 assert.equal(negotiationTimeLabel(checkInvitation({...row,status:'proposed'},{intentId,performerId})),'Мастер ещё не ответил');
 const selected=checkAction(row,{id,intentId,performerId,version:1,status:'selected'});
 assert.equal(negotiationTimeLabel(selected),'На ваше время');
 assert.equal(negotiationTimeLabel({...selected,startsAt:'2099-12-07T09:00:00.000Z'}),'Другое время');
 assert.match(negotiationTimeLabel({...selected,status:'cancelled'}),/Отменённое/);
});

test('calendar response belongs only to the exact selected interval, and proves no booking',()=>{
 const selected=checkAction(row,{id,intentId,performerId,version:1,status:'selected'});
 const data={kind:'planned_time_check',reservationId:id,version:2,startsAt,endsAt,
   checkedAt:'2099-12-06T08:00:00.000Z',overlap:true,activeJob:false,availabilityVerified:false,slotReserved:false};
 assert.equal(checkPlannedTime(data,selected).overlap,true);
 for(const wrong of [{version:1},{reservationId:intentId},{endsAt:'2099-12-07T10:01:00Z'},{slotReserved:true},
   {availabilityVerified:true},{checkedAt:startsAt},{overlap:0}]){
   assert.throws(()=>checkPlannedTime({...data,...wrong},selected));
 }
 assert.throws(()=>checkPlannedTime(data,{...selected,status:'cancelled'}));
});

test('server deadline distinguishes elapsed proposals, sweep expiry and manual cancellation',()=>{
 const make=(status:string,deadline:unknown)=>({...page,items:[{...page.items[0],status,deadline}]});
 const unread=checkNegotiationPage(make('selected','elapsed'),1,'owner').items[0]!;
 assert.match(planningDeadlineLabel(unread)??'',/Брони нет.*создайте новый запрос/);
 assert.equal(checkNegotiationPage(make('proposed','elapsed'),1,'owner').items[0]!.deadline,'elapsed');
 const expired=checkNegotiationPage(make('cancelled','expired'),1,'owner').items[0]!;
 assert.match(planningDeadlineLabel({...expired,side:'performer'})??'',/истёк.*владелец может создать/);
 assert.equal(planningDeadlineLabel(checkNegotiationPage(make('cancelled',null),1,'owner').items[0]!),null);
 assert.equal(planningDeadlineLabel(checkNegotiationPage(page,1,'owner').items[0]!),null);
 assert.throws(()=>checkNegotiationPage(make('selected','expired'),1,'owner'));
 assert.throws(()=>checkNegotiationPage(make('cancelled','elapsed'),1,'owner'));
 assert.throws(()=>checkNegotiationPage(make('proposed','tampered'),1,'owner'));
});
