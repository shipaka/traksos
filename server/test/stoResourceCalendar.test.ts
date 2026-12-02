import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeResources} from '../../web/src/screens/stoResourceWorkspaceView.ts';
import {calendarDays,dayLoad,localInput} from '../../web/src/screens/stoResourceCalendar.ts';
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',b='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',w='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const from='2026-12-01T20:30:00.000Z',until='2026-12-01T22:30:00.000Z';
const base={organizationId:id,centerId:b,periodId:id,asOf:'2026-12-01T20:45:00.000Z',canAutoBook:false,bays:[],workers:[],bookings:[],
  plans:[{id:b,bookingId:id,bayId:b,from,until}],
  assignments:[{id:w,bookingId:id,workerId:null,kind:'electric',from,until}],
  jointPlans:[{id,bookingId:id,bayPlanId:b,assignmentId:w,canChange:false}],schedules:[]};
test('same snapshot requires exact linked children, interval and booking',()=>{
  const v=decodeResources(base,id,b);
  assert.equal(v.jointPlans[0].workerId,null);
  assert.throws(()=>decodeResources({...base,assignments:[]},id,b));
  assert.throws(()=>decodeResources({...base,jointPlans:[{...base.jointPlans[0],canChange:true}]},id,b));
  assert.throws(()=>decodeResources({...base,assignments:[{...base.assignments[0],until:'2026-12-01T23:00:00.000Z'}]},id,b));
});
test('calendar crosses midnight and distinguishes missing past coverage',()=>{
  const v=decodeResources(base,id,b);
  assert.equal(calendarDays(v.asOf)[0],'2026-12-01');
  assert.equal(dayLoad(v,'2026-12-01')[22].coverage,'past_not_loaded');
  assert.equal(dayLoad(v,'2026-12-01')[23].coverage,'remaining_hour');
  assert.equal(dayLoad(v,'2026-12-02')[0].bayCount,1);
  assert.equal(dayLoad(v,'2026-12-02')[1].unknownWorkerAssignments,1);
  assert.equal(dayLoad(v,'2026-12-02')[2].bayCount,0);
  assert.equal(localInput(from),'2026-12-01T23:30');
});
test('distinct resources per hour, not simultaneous occupancy or double-counting pair',()=>{
  const v=decodeResources({...base,plans:[...base.plans,{...base.plans[0],id:w}]},id,b);
  assert.equal(dayLoad(v,'2026-12-02')[0].bayCount,1);
  assert.equal(dayLoad(v,'2026-12-02')[0].workerCount,0);
  assert.throws(()=>dayLoad(v,'2026-11-30'));
});
