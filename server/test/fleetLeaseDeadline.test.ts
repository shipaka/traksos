import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectFleetLeaseDeadlines as project,type LeaseRevision,type LeaseDeadlineInput} from '../src/domain/fleetLeaseDeadline.ts';

const row=(p:Partial<LeaseRevision>={}):LeaseRevision=>({
  organizationId:'org-a',authorityEpoch:'epoch-2',contractId:'contract-a',
  vehicleId:'vehicle-a',kind:'leasing',revision:1,state:'confirmed',endOn:'2026-12-01',...p
});
const input=(revisions:LeaseRevision[],p:Partial<LeaseDeadlineInput>={}):LeaseDeadlineInput=>({
  organizationId:'org-a',authorityEpoch:'epoch-2',coverage:'complete',
  from:'2026-11-01',to:'2026-12-31',asOf:'2026-12-01',revisions,...p
});
test('confirmed dates classify without changing contract state; inclusive bounds',()=>{
  const result=project(input([row({contractId:'a',endOn:'2026-11-01'}),
    row({contractId:'b'}),row({contractId:'c',endOn:'2026-12-31',kind:'rental'})]));
  assert.equal(result.status,'complete');
  assert.deepEqual(result.items.map(x=>x.status),['overdue','due_today','upcoming']);
  assert.equal(result.unknown,0);
});
test('extension outside window suppresses old date regardless of row ordering',()=>{
  const newer=row({revision:2,endOn:'2027-01-15'});
  assert.deepEqual(project(input([newer,row()])),{status:'complete',items:[],unknown:0});
  assert.deepEqual(project(input([row(),newer])),{status:'complete',items:[],unknown:0});
});
test('latest uncertain or cleared date is unknown, ended contract omitted',()=>{
  const result=project(input([row(),row({revision:2,state:'unconfirmed'}),
    row({contractId:'b',endOn:null}),row({contractId:'c',state:'ended'})]));
  assert.deepEqual(result,{status:'complete',items:[],unknown:2});
});
test('partial coverage is not an empty calendar',()=>{
  assert.deepEqual(project(input([],{coverage:'partial'})),{status:'unavailable',items:[],unknown:null});
});
test('cross organization, stale authority epoch, or vehicle identity change fails closed',()=>{
  for(const rows of [[row({organizationId:'org-b'})],[row({authorityEpoch:'epoch-1'})],
    [row(),row({revision:2,vehicleId:'vehicle-b'})]]){
    assert.equal(project(input(rows)).status,'unavailable');
  }
});
test('duplicate revisions and invalid calendar days fail closed',()=>{
  assert.equal(project(input([row(),row()])).status,'unavailable');
  assert.equal(project(input([row({endOn:'2026-02-30'})])).status,'unavailable');
  assert.equal(project(input([],{from:'2026-12-02',to:'2026-12-01'})).status,'unavailable');
});
test('multiple contracts per vehicle remain distinct, ordered deterministically',()=>{
  const result=project(input([row({contractId:'z'}),row({contractId:'a',kind:'rental'})]));
  assert.deepEqual(result.items.map(x=>x.contractId),['a','z']);
});
