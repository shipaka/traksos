import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proposeLocationChange,locationChangeReadiness,type LocationOrderSnapshot,type LocationTariffEvidence,type LocationConsent} from '../src/domain/orderLocationConsent.ts';

const order:LocationOrderSnapshot={orderId:'order-1',revision:'rev-1',ownerId:'owner-1',performerId:'master-1',
  status:'accepted',service:'master',location:{lat:59.9,lng:30.3,regionId:'spb',zoneId:'zone-1'},
  agreedCallOut:100000,standaloneRoadCall:true,reconsentEligible:true};
const quote:LocationTariffEvidence={orderId:order.orderId,orderRevision:order.revision,quoteId:'quote-1',tariffRevision:'tariff-1',
  location:{lat:59.95,lng:30.4,regionId:'spb',zoneId:'zone-2'},callOut:120000,currency:'RUB',
  issuedAtMs:100,expiresAtMs:1000,verified:true};
const proposal=()=>{const p=proposeLocationChange(order,quote,'proposal-1',200);assert.ok(p);return p;};
const approvals=(digest:string):LocationConsent[]=>[
  {actorId:'owner-1',role:'owner',decision:'approve',proposalDigest:digest,decidedAtMs:250},
  {actorId:'master-1',role:'performer',decision:'approve',proposalDigest:digest,decidedAtMs:260}
];

test('P12-01: proposal retains old and new exact point and canonical call-out',()=>{
  const p=proposal();
  assert.deepEqual(p.previousLocation,order.location);
  assert.deepEqual(p.nextLocation,quote.location);
  assert.equal(p.oldCallOut,100000);
  assert.equal(p.newCallOut,120000);
  assert.notEqual(p.previousLocation,order.location);
  assert.notEqual(p.nextLocation,quote.location);
  assert.match(p.digest,/^[a-f0-9]{64}$/);
});

test('P12-01: both distinct parties must explicitly accept; refusal never becomes ready',()=>{
  const p=proposal(),a=approvals(p.digest);
  assert.equal(locationChangeReadiness(p,order,quote,[],300),'pending');
  assert.equal(locationChangeReadiness(p,order,quote,a.slice(0,1),300),'pending');
  assert.equal(locationChangeReadiness(p,order,quote,a,300),'ready_for_transaction_review');
  assert.equal(locationChangeReadiness(p,order,quote,[a[0]!,{...a[1]!,decision:'reject'}],300),'rejected');
});

test('P12-01: en-route proposal supported, stage transition invalidates prior consent',()=>{
  const p=proposal(),a=approvals(p.digest);
  const moving:LocationOrderSnapshot={...order,status:'en_route'};
  assert.equal(locationChangeReadiness(p,moving,quote,a,300),'blocked');
  const next=proposeLocationChange(moving,quote,'proposal-2',200);
  assert.ok(next);
  assert.equal(locationChangeReadiness(next,moving,quote,approvals(next.digest),300),'ready_for_transaction_review');
});

test('P12-01: unsupported order states and financial scopes fail closed',()=>{
  const variants:LocationOrderSnapshot[]=[
    {...order,status:'searching'},{...order,status:'arrived'},{...order,status:'working'},
    {...order,status:'completed'},{...order,service:'consult'},{...order,performerId:null},
    {...order,performerId:order.ownerId},{...order,standaloneRoadCall:false},{...order,reconsentEligible:false}
  ];
  for(const candidate of variants)assert.equal(proposeLocationChange(candidate,quote,'proposal-1',200),null);
});

test('P12-01: quote must be verified, current, valid and describe a new same-region point',()=>{
  const variants:LocationTariffEvidence[]=[
    {...quote,verified:false},{...quote,orderId:'other'},{...quote,orderRevision:'old'},
    {...quote,location:{...quote.location,regionId:'other'}},{...quote,location:order.location},
    {...quote,location:{...quote.location,lat:91}},{...quote,location:{...quote.location,lng:NaN}},
    {...quote,callOut:-1},{...quote,callOut:1.5},{...quote,callOut:Number.MAX_SAFE_INTEGER+1},
    {...quote,issuedAtMs:201},{...quote,expiresAtMs:200}
  ];
  for(const candidate of variants)assert.equal(proposeLocationChange(order,candidate,'proposal-1',200),null);
});

test('P12-01: stale order, modified proposal, changed tariff or expired quote block apply review',()=>{
  const p=proposal(),a=approvals(p.digest);
  for(const candidate of [
    {...order,revision:'rev-2'},{...order,performerId:'other-master'},{...order,agreedCallOut:101000},
    {...order,location:{...order.location,lat:59.91}}
  ])assert.equal(locationChangeReadiness(p,candidate,quote,a,300),'blocked');
  assert.equal(locationChangeReadiness({...p,newCallOut:1},order,quote,a,300),'blocked');
  assert.equal(locationChangeReadiness(p,order,{...quote,tariffRevision:'tariff-2'},a,300),'blocked');
  assert.equal(locationChangeReadiness(p,order,{...quote,callOut:130000},a,300),'blocked');
  assert.equal(locationChangeReadiness(p,order,quote,a,1000),'blocked');
});

test('P12-01: wrong actor, duplicate role, old or future consent and wrong digest are blocked',()=>{
  const p=proposal(),a=approvals(p.digest),owner=a[0]!;
  for(const candidate of [
    {...owner,actorId:'other-owner'},{...owner,proposalDigest:'wrong'},
    {...owner,decidedAtMs:199},{...owner,decidedAtMs:301}
  ])assert.equal(locationChangeReadiness(p,order,quote,[candidate],300),'blocked');
  assert.equal(locationChangeReadiness(p,order,quote,[owner,owner],300),'blocked');
});
