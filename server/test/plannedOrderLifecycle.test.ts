import test from 'node:test';
import assert from 'node:assert/strict';
import {scheduledActivationDecision,type ScheduledEvidence} from '../src/domain/plannedOrderLifecycle.ts';
import {canDo,transition,statusLabels,type Actor,type Action} from '../src/domain/orderState.ts';
const evidence:ScheduledEvidence={now:'2026-12-07T08:00:00.000Z',activationAt:'2026-12-07T08:00:00.000Z',
  workStartsAt:'2026-12-07T09:00:00.000Z',workEndsAt:'2026-12-07T11:00:00.000Z',reservedUntil:'2026-12-07T11:30:00.000Z',
  exactReservation:true,currentAuthority:true,currentTerms:true,verifiedLivePayment:true,performerBusy:false,overlappingReservation:false,releaseEnabled:true};
test('scheduled order has a distinct status and no legacy action, including admin override',()=>{
  assert.equal(statusLabels.scheduled,'Запланирован выезд');
  const actors:Actor[]=['client','performer','system','admin'];
  const actions:Action[]=['accept','depart','arrive','start_work','propose_amount','confirm_amount','dispute_amount','cancel','expire','retry','finish_consult','owner_approve'];
  for(const actor of actors){
    assert.deepEqual(canDo('scheduled',actor),[]);
    for(const action of actions)assert.throws(()=>transition('scheduled',action,actor));
  }
  assert.equal(transition('accepted','depart','performer'),'en_route');
  assert.equal(transition('searching','accept','performer'),'accepted');
});
test('release can be considered only inside the preparation window',()=>{
  const at=(now:string)=>scheduledActivationDecision({...evidence,now});
  assert.deepEqual(at('2026-12-07T07:59:59.999Z'),{state:'waiting',blockers:['before_activation'],mayActivate:false});
  assert.deepEqual(at(evidence.activationAt),{state:'eligible',blockers:[],mayActivate:true});
  assert.equal(at('2026-12-07T08:59:59.999Z').mayActivate,true);
  assert.deepEqual(at(evidence.workStartsAt),{state:'review_required',blockers:['late_start'],mayActivate:false});
  assert.deepEqual(at(evidence.reservedUntil),{state:'review_required',blockers:['slot_expired'],mayActivate:false});
});
test('due time cannot override payment, terms, authority, assignment or capacity blockers',()=>{
  const result=scheduledActivationDecision({...evidence,exactReservation:false,currentAuthority:false,currentTerms:false,
    verifiedLivePayment:false,performerBusy:true,overlappingReservation:true,releaseEnabled:false});
  assert.deepEqual(result,{state:'review_required',blockers:['reservation_changed','authority_changed','terms_changed',
    'live_payment_unverified','performer_busy','reservation_overlap','release_unavailable'],mayActivate:false});
  assert.equal(scheduledActivationDecision({...evidence,releaseEnabled:false}).mayActivate,false);
  assert.equal(scheduledActivationDecision({...evidence,verifiedLivePayment:false}).mayActivate,false);
});
test('invalid, noncanonical and excessive buffered intervals fail closed',()=>{
  for(const patch of [{now:'bad'},{activationAt:'2026-12-07T08:00:00Z'},{workEndsAt:evidence.workStartsAt},
    {reservedUntil:'2026-12-10T11:30:00.000Z'},{workStartsAt:evidence.activationAt}]){
    assert.deepEqual(scheduledActivationDecision({...evidence,...patch}),{state:'review_required',blockers:['invalid_interval'],mayActivate:false});
  }
});
