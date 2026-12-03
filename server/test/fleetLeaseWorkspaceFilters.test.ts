import {test} from 'node:test';
import assert from 'node:assert/strict';
import {leaseWorkspaceRangePreset,filterLeaseWorkspaceRows,leaseWorkspaceCounts} from '../../web/src/screens/fleetLeaseWorkspaceFilters.ts';
import {leaseCalendarView,type LeaseCalendarContext,type LeaseCalendarRow} from '../../web/src/screens/fleetLeaseCalendarView.ts';

const actorId='10000000-0000-4000-8000-000000000001',vehicle='10000000-0000-4000-8000-000000000002';
const c:LeaseCalendarContext={capability:'fleet_lease_calendar_owner',actorId,sessionEpoch:'a',scopeEpoch:'b',
  generation:1,from:'2026-11-01',to:'2026-12-31'};
const row:LeaseCalendarRow={id:'a'.repeat(64),vehicle_id:vehicle,kind:'leasing',day:'2026-12-01',
  status:'due_today',source:'confirmed_contract',vehicle_label:'DAF XF'};
const rows:LeaseCalendarRow[]=[row,{...row,id:'b'.repeat(64),kind:'rental',status:'overdue'},
  {...row,id:'c'.repeat(64),status:'upcoming'}];
function decode(items:unknown[],now=1001){
  return leaseCalendarView(c,{context:c,receivedAtMs:1000,payload:{status:'complete',items,unknown:0,truncated:false}},now,true);
}
test('range presets anchored to Moscow civil date, leap and year boundaries',()=>{
  assert.deepEqual(leaseWorkspaceRangePreset('2026-12-01','around'),{from:'2026-11-01',to:'2026-12-31'});
  assert.deepEqual(leaseWorkspaceRangePreset('2024-02-29','next'),{from:'2024-02-29',to:'2024-03-30'});
  assert.deepEqual(leaseWorkspaceRangePreset('1900-01-01','past'),{from:'1900-01-01',to:'1900-01-01'});
  assert.deepEqual(leaseWorkspaceRangePreset('2026-02-30','today'),{from:'',to:''});
});
test('status and kind filters operate only on loaded rows and preserve input',()=>{
  assert.deepEqual(leaseWorkspaceCounts(rows),{overdue:1,due_today:1,upcoming:1});
  assert.deepEqual(filterLeaseWorkspaceRows(rows,{kind:'leasing',status:'all'}),[rows[0],rows[2]]);
  assert.deepEqual(filterLeaseWorkspaceRows(rows,{kind:'rental',status:'upcoming'}),[]);
  assert.equal(rows.length,3);
});
test('label DTO is exact, consistent across a vehicle and hidden on expiry',()=>{
  assert.deepEqual(decode(rows).items,rows);
  assert.equal(decode(rows,31000).status,'unavailable');
  assert.equal(decode([row,{...rows[1],vehicle_label:'different'}]).status,'unavailable');
  for(const vehicle_label of ['','x'.repeat(161),' DAF','DAF\u202e',42])
    assert.equal(decode([{...row,vehicle_label}]).status,'unavailable');
  assert.equal(decode([{...row,vehicle_label:null}]).status,'complete');
  assert.equal(decode([{...row,plate:'private'}]).status,'unavailable');
  const {vehicle_label,...legacy}=row;
  assert.equal(decode([legacy]).status,'complete');
  assert.equal(decode([legacy,rows[1]]).status,'unavailable');
});
