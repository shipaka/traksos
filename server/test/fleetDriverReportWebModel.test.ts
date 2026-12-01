import test from 'node:test';
import assert from 'node:assert/strict';
import {actionsFor,submitCommand,actionCommand,makeReportRequest,localDateTime,
  type Report,type Capabilities,type SubmitForm} from '../../web/src/screens/fleetDriverReportModel.ts';
const item:Report={id:'report',revision:2,component:'Тормоза',symptoms:'Симптом',
  observedAt:'2026-12-01T10:00:00Z',odometerKm:null,reportedUrgency:'urgent',
  status:'reviewing',changedAt:'2026-12-01T10:00:00Z',recommendation:null};
const cap:Capabilities={role:'mechanic',canSubmit:false,canReview:true,canDecide:false,canReadHistory:false};
test('actions follow current server role, explicit capability and status',()=>{
  assert.deepEqual(actionsFor(item,cap),['recommend']);
  assert.deepEqual(actionsFor(item,{...cap,canReview:false}),[]);
  assert.deepEqual(actionsFor(item,{...cap,role:'driver'}),[]);
  assert.deepEqual(actionsFor({...item,status:'submitted'},cap),['acknowledge']);
  assert.deepEqual(actionsFor({...item,status:'awaiting_owner'},{...cap,role:'owner',canDecide:true}),['resolve','return_for_review']);
  assert.deepEqual(actionsFor({...item,status:'closed'},{...cap,role:'owner',canDecide:true}),[]);
});
test('submission preserves zero mileage, validates date, and freezes retry JSON',()=>{
  const at='2026-12-01T10:00:00Z';
  const form:SubmitForm={component:'  Пневмосистема ',symptoms:'Падение давления',
    observedLocal:localDateTime(at),odometer:'0',urgency:'attention'};
  const command=submitCommand(form,Date.parse(at)+60000);
  assert.equal(command.kind,'submit');
  if(command.kind!=='submit')throw Error('wrong command');
  assert.equal(command.odometerKm,0);
  assert.equal(command.component,'Пневмосистема');
  assert.throws(()=>submitCommand({...form,odometer:'-1'},Date.parse(at)));
  assert.throws(()=>submitCommand({...form,observedLocal:'2026-02-31T12:00'},Date.parse(at)));
  assert.throws(()=>actionCommand('recommend','  '));
  const pending=makeReportRequest('same-key',null,command);
  command.symptoms='changed';
  assert.equal(JSON.parse(pending.body).command.symptoms,'Падение давления');
  assert.equal(JSON.parse(pending.body).requestId,'same-key');
  assert.equal(JSON.parse(makeReportRequest('key',item,actionCommand('recommend','Проверить')).body).expectedRevision,2);
});
