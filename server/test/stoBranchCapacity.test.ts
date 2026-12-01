import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectStoBranchCapacity,type CapacitySource,type Observation,type Reservation} from '../src/domain/stoBranchCapacity.ts';
const period={organizationId:'org',centerId:'center',periodId:'epoch',since:1000};
const scope={centerId:period.centerId,periodId:period.periodId};
const asOf=10000;
const obs=(id:string,bayId:string,state:Observation['state'],at=asOf,bookingId:string|null=null):Observation=>({id,bayId,state,at,bookingId,...scope});
const plan=(id:string,bayId:string,bookingId:string,from:number,until:number):Reservation=>({id,bayId,bookingId,from,until,state:'planned',...scope});
const base:CapacitySource={inventoryComplete:true,observationsComplete:true,plansComplete:true,
  bays:['a','b','c'].map(id=>({id,label:id,active:true,...scope})),
  observations:[],reservations:[],bookings:['job','other'].map(id=>({id,centerId:scope.centerId,createdAt:2000}))};
const run=(patch:Partial<CapacitySource>)=>projectStoBranchCapacity(period,asOf,500,{...base,...patch});
test('unobserved or stale bay is unknown, not free',()=>{
  const x=run({observations:[obs('1','a','free'),obs('2','b','free',9000)]});
  assert.equal(x.counts.free_observed,1);assert.equal(x.counts.unknown,2);
  assert.equal(x.canAutoBook,false);
});
test('external occupation needs no invented booking; plan and observation independent',()=>{
  const x=run({observations:[obs('1','a','occupied'),obs('2','b','free')],
    reservations:[plan('p','b','job',9000,11000)]});
  assert.equal(x.bays[0].state,'occupied_observed');
  assert.equal(x.bays[1].state,'free_observed');assert.equal(x.bays[1].plan,'reserved_now');
  assert.ok(!JSON.stringify(x).includes('job'));
});
test('conflicting simultaneous observations and duplicate current physical occupation are not counted as free',()=>{
  const x=run({observations:[obs('1','a','free'),obs('2','a','unavailable'),
    obs('3','b','occupied',asOf,'job'),obs('4','c','occupied',asOf,'job')]});
  assert.equal(x.counts.conflict,3);
});
test('overlapping future plans are distinct from actual occupation; touching intervals valid',()=>{
  const x=run({reservations:[plan('1','a','job',10000,12000),plan('2','a','other',12000,13000),
    plan('3','b','job',11000,12500)]});
  assert.equal(x.bays[0].plan,'conflict');assert.equal(x.bays[1].plan,'conflict');
  assert.equal(x.counts.unknown,3);
  assert.equal(run({reservations:[plan('1','a','job',10000,12000),plan('2','a','other',12000,13000)]}).bays[0].plan,'reserved_now');
});
test('partial coverage does not claim free or unreserved bays',()=>{
  const x=run({inventoryComplete:false,observationsComplete:false,plansComplete:false,observations:[obs('1','a','free')]});
  assert.equal(x.inventoryCoverage,'partial');assert.equal(x.counts.unknown,3);assert.equal(x.bays[0].plan,'unknown');
});
test('foreign period, booking or bay and duplicate evidence rejected',()=>{
  for(const patch of [{observations:[{...obs('1','a','free'),periodId:'old'}]},
    {observations:[obs('1','a','occupied',asOf,'foreign')]},
    {reservations:[plan('1','foreign','job',10000,11000)]},
    {observations:[obs('1','a','free'),obs('1','b','free')]}]){
    assert.throws(()=>run(patch));
  }
});
