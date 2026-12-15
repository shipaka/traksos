import {test} from 'node:test';
import assert from 'node:assert/strict';
import {freshFleetDraft,reconcileFleetDraft,fleetDriverLabel,groupClosedCases} from '../../web/src/screens/fleetArchiveQa20261210.ts';
const settings=(perOrder:number|null=95000)=>({mode:'limit',perOrder,perMonth:null,allow:{repair:true,tow:true}});
test('untouched limits and service permissions follow server refresh',()=>{
  const next={...settings(180000),allow:{repair:false,tow:true}};
  const r=reconcileFleetDraft(freshFleetDraft(settings()),next);
  assert.equal(r.limits.perOrder,'1800');assert.equal(r.settings.allow.repair,false);assert.deepEqual(r.conflicts,[]);
});
test('dirty limit survives refresh and conflicting server change is visible',()=>{
  const d=freshFleetDraft(settings());d.limits={...d.limits,perOrder:'4000'};
  const r=reconcileFleetDraft(d,settings(180000));
  assert.equal(r.limits.perOrder,'4000');assert.equal(r.baseline.perOrder,180000);
  assert.deepEqual(r.conflicts,['лимит на заказ']);
});
test('unrelated refresh preserves dirty limit without claiming conflict',()=>{
  const d=freshFleetDraft(settings());d.limits={...d.limits,perOrder:'4000'};
  const r=reconcileFleetDraft(d,{...settings(),perMonth:500000});
  assert.equal(r.limits.perOrder,'4000');assert.equal(r.limits.perMonth,'5000');assert.deepEqual(r.conflicts,[]);
});
test('masked driver contact still denotes assignment',()=>{
  assert.equal(fleetDriverLabel({name:null,phone:'+7 900 ***-00-00'}),'+7 900 ***-00-00');
  assert.match(fleetDriverLabel({name:'',phone:null}),/назначен/);
  assert.equal(fleetDriverLabel(null),'Не назначен');
});
test('closed continuation and linked booking appear in one case; independent booking remains separate',()=>{
  const orders=[{id:'a',case_root_id:'a',created_at:'2026-12-01'},{id:'b',case_root_id:'a',continuation_of:'a',created_at:'2026-12-02'}];
  const bookings=[{id:'x',fromOrderId:'b'},{id:'y'},{id:'x',fromOrderId:'b'}];
  const r=groupClosedCases(orders,bookings);
  assert.equal(r.list.length,1);assert.deepEqual(r.list[0].orders.map(x=>x.id),['a','b']);
  assert.deepEqual(r.list[0].bookings.map(x=>x.id),['x']);assert.deepEqual(r.loose.map(x=>x.id),['y']);
});
test('legacy consult linkage is preserved and distinct cases do not merge',()=>{
  const r=groupClosedCases([{id:'c',created_at:'2026-12-01'},{id:'d',consult_of:'c',created_at:'2026-12-02'},{id:'e',created_at:'2026-12-03'}],[]);
  assert.equal(r.list.length,2);assert.deepEqual(r.list[1].orders.map(x=>x.id),['c','d']);
});

test('archive uses the stored end date for closed cases without changing step chronology',()=>{
 const r=groupClosedCases([
  {id:'old',status:'cancelled',created_at:'2026-11-02T00:00:00Z',cancelled_at:'2026-12-13T00:00:00Z'},
  {id:'new',status:'completed',created_at:'2026-12-09T00:00:00Z',completed_at:'2026-12-11T00:00:00Z'},
  {id:'child',case_root_id:'old',status:'completed',created_at:'2026-12-01T00:00:00Z',completed_at:'2026-12-02T00:00:00Z'},
 ],[
  {id:'tied',fromOrderId:'new',status:'closed',closedAt:'2026-12-12T00:00:00Z'},
  {id:'looseOld',status:'closed',closedAt:'2026-12-04T00:00:00Z'},
  {id:'looseNew',status:'closed',closedAt:'2026-12-08T00:00:00Z'},
 ]);
 assert.deepEqual(r.list.map(g=>g.orders.map(o=>o.id)),[['old','child'],['new']]);
 assert.deepEqual(r.loose.map(b=>b.id),['looseNew','looseOld']);
});
