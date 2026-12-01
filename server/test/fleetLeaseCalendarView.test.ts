import {test} from 'node:test';
import assert from 'node:assert/strict';
import {leaseCalendarView as view,leaseCalendarGroups as groups,type LeaseCalendarContext,type LeaseCalendarEnvelope} from '../../web/src/screens/fleetLeaseCalendarView.ts';
const current:LeaseCalendarContext={capability:'fleet_lease_calendar_owner',
  actorId:'10000000-0000-4000-8000-000000000001',sessionEpoch:'session-a',
  scopeEpoch:'scope-a',generation:1,from:'2026-12-01',to:'2026-12-07'};
const row={id:'a'.repeat(64),vehicle_id:'10000000-0000-4000-8000-000000000002',
  kind:'leasing',day:'2026-12-02',status:'upcoming',source:'confirmed_contract'};
const envelope=(payload:unknown={status:'complete',items:[row],unknown:0,truncated:false}):LeaseCalendarEnvelope=>
  ({context:{...current},receivedAtMs:1000,payload});
test('confirmed rows stay separate and group deterministically',()=>{
  const r=view(current,envelope({status:'complete',items:[row,{...row,id:'b'.repeat(64),day:'2026-12-01',status:'due_today'}],unknown:2,truncated:false}),1001,true);
  assert.equal(r.status,'complete');assert.equal(r.unknown,2);
  assert.deepEqual(groups(r).map(x=>x.day),['2026-12-01','2026-12-02']);
});
test('missing capability or background hides all private rows',()=>{
  assert.equal(view(null,envelope(),1001,true).status,'hidden');
  assert.equal(view(current,envelope(),1001,false).status,'hidden');
});
test('session scope generation and range mismatch reject old responses',()=>{
  for(const patch of [{sessionEpoch:'session-b'},{scopeEpoch:'scope-b'},{generation:2},{from:'2026-12-02'}]){
    assert.equal(view({...current,...patch},envelope(),1001,true).status,'unavailable');
  }
});
test('expiry and backwards clock fail closed',()=>{
  for(const now of [999,31000,40000,NaN])assert.equal(view(current,envelope(),now,true).status,'unavailable');
});
test('unknown or unavailable is not a confirmed empty calendar',()=>{
  assert.equal(view(current,envelope({status:'unavailable',items:[],unknown:null,truncated:false}),1001,true).status,'unavailable');
  assert.deepEqual(view(current,envelope({status:'complete',items:[],unknown:1,truncated:false}),1001,true),
    {status:'complete',items:[],unknown:1,truncated:false});
});
test('malformed dates, IDs, extra fields or duplicate rows reject entire DTO',()=>{
  for(const items of [[{...row,day:'2026-02-30'}],[{...row,day:'2026-12-08'}],[{...row,vehicle_id:'bad'}],
    [{...row,contractId:'private'}],[{...row,status:'ended'}],[row,row]]){
    assert.equal(view(current,envelope({status:'complete',items,unknown:0,truncated:false}),1001,true).status,'unavailable');
  }
});
test('explicit truncation must agree with 500-row cap',()=>{
  const items=Array.from({length:500},(_,i)=>({...row,id:i.toString(16).padStart(64,'0')}));
  assert.equal(view(current,envelope({status:'complete',items,unknown:0,truncated:true}),1001,true).truncated,true);
  assert.equal(view(current,envelope({status:'complete',items:[row],unknown:0,truncated:true}),1001,true).status,'unavailable');
});
