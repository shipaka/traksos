import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proposeLocationChange,type LocationOrderSnapshot,type LocationTariffEvidence} from '../src/domain/orderLocationConsent.ts';
import {planLocationDecision,type LocationDecisionHistory,type LocationDecisionAuthority,type LocationDecisionCommand,type LocationDecisionEvent} from '../src/domain/orderLocationDecisionHistory.ts';

const order:LocationOrderSnapshot={orderId:'order-1',revision:'r1',ownerId:'owner',performerId:'master',
  status:'en_route',service:'master',location:{lat:59.9,lng:30.3,regionId:'spb',zoneId:'z1'},
  agreedCallOut:100000,standaloneRoadCall:true,reconsentEligible:true};
const quote:LocationTariffEvidence={orderId:order.orderId,orderRevision:order.revision,quoteId:'q1',
  tariffRevision:'t1',location:{lat:59.95,lng:30.4,regionId:'spb',zoneId:'z2'},callOut:120000,
  currency:'RUB',issuedAtMs:100,expiresAtMs:1000,verified:true};
const p=proposeLocationChange(order,quote,'p1',200)!;
const auth=(role:'owner'|'performer'):LocationDecisionAuthority=>({verified:true,role,
  actorId:role==='owner'?'owner':'master',orderId:p.orderId,orderRevision:p.orderRevision,proposalDigest:p.digest});
const command=(requestId:string,action:LocationDecisionCommand['action']='approve'):LocationDecisionCommand=>
  ({requestId,action,proposalDigest:p.digest});
const history=(events:LocationDecisionEvent[]=[]):LocationDecisionHistory=>
  ({complete:true,proposalId:p.proposalId,proposalDigest:p.digest,events});
const run=(events:LocationDecisionEvent[],role:'owner'|'performer',c:LocationDecisionCommand,now=400)=>
  planLocationDecision(p,order,quote,history(events),auth(role),c,now);
function append(events:LocationDecisionEvent[],role:'owner'|'performer',c:LocationDecisionCommand,now:number){
  const r=run(events,role,c,now);
  assert.equal(r.kind,'append_candidate');
  if(r.kind!=='append_candidate')throw new Error('expected candidate');
  return r;
}
const first=()=>append([],'owner',command('a'),250).event;
const both=()=>{const a=first();return [a,append([a],'performer',command('b'),260).event];};

test('both current parties give exact consent; readiness is advisory only',()=>{
  const a=append([],'owner',command('a'),250);
  assert.equal(a.state,'pending');
  const b=append([a.event],'performer',command('b'),260);
  assert.equal(b.state,'ready_for_transaction_review');
  assert.equal(b.event.sequence,2);
  assert.deepEqual(order.location,p.previousLocation);
  assert.equal(order.agreedCallOut,p.oldCallOut);
});
test('same command replay returns receipt, conflicts and duplicate roles blocked',()=>{
  const events=[first()];
  assert.deepEqual(run(events,'owner',command('a')),{kind:'duplicate',state:'pending',sequence:1});
  assert.equal(run(events,'owner',command('a','reject')).kind,'blocked');
  assert.equal(run(events,'performer',command('a')).kind,'blocked');
  assert.equal(run(events,'owner',command('new')).kind,'blocked');
});
test('explicit rejection terminal; replay cannot reopen the proposal',()=>{
  const a=first(),r=append([a],'performer',command('r','reject'),260);
  assert.equal(r.state,'rejected');
  assert.equal(run([a,r.event],'performer',command('new')).kind,'blocked');
  assert.deepEqual(run([a,r.event],'performer',command('r','reject')),{kind:'duplicate',state:'rejected',sequence:2});
});
test('either party may cancel even after both approvals, before separate apply transaction',()=>{
  const events=both(),cancel=append(events,'owner',command('c','cancel'),270);
  assert.equal(cancel.state,'cancelled');
  assert.equal(run([...events,cancel.event],'performer',command('next')).kind,'blocked');
  assert.deepEqual(run([...events,cancel.event],'owner',command('a')),{kind:'duplicate',state:'cancelled',sequence:1});
});
test('history gaps, duplicate identifiers, forged actor and backward time are blocked',()=>{
  const [a,b]=both();
  for(const rows of [[{...a,sequence:2}],[a,{...b,requestId:a.requestId}],
    [{...a,actorId:'intruder'}],[a,{...b,atMs:249}],[{...a,proposalDigest:'wrong'}]])
    assert.equal(run(rows,'owner',command('new','cancel')).kind,'blocked');
  assert.equal(planLocationDecision(p,order,quote,{...history([a]),complete:false},auth('owner'),command('new'),400).kind,'blocked');
});
test('authorization, proposal identity and current order/tariff must still match on replay',()=>{
  const a=first(),c=command('a');
  for(const authority of [{...auth('owner'),verified:false},{...auth('owner'),actorId:'intruder'},
    {...auth('owner'),orderId:'other'},{...auth('owner'),orderRevision:'old'}])
    assert.equal(planLocationDecision(p,order,quote,history([a]),authority,c,400).kind,'blocked');
  assert.equal(planLocationDecision(p,{...order,revision:'r2'},quote,history([a]),auth('owner'),c,400).kind,'blocked');
  assert.equal(planLocationDecision(p,order,{...quote,tariffRevision:'t2'},history([a]),auth('owner'),c,400).kind,'blocked');
  assert.equal(run([a],'owner',c,1000).kind,'blocked');
});
test('no events may follow cancellation; future timestamps and foreign proposal commands fail closed',()=>{
  const a=append([],'performer',command('c','cancel'),250).event;
  const rogue={...first(),sequence:2,atMs:260};
  assert.equal(run([a,rogue],'owner',command('next')).kind,'blocked');
  assert.equal(run([first()],'owner',command('a'),249).kind,'blocked');
  assert.equal(run([],'owner',{...command('a'),proposalDigest:'other'}).kind,'blocked');
});
