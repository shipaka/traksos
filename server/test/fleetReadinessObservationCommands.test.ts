import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildObservationCommand,decodeObservation,verifyObservationAck,decodeObservationPage,type Draft,type Scope,type SourceChoice} from '../../web/src/screens/fleetReadinessObservationCommands.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope:Scope={organizationId:id(1),vehicleId:id(2),observationId:id(3)};
const choices:SourceChoice[]=[{id:id(4),type:'inspection',label:'Осмотр'}];
const draft:Draft={kind:'recorded',from:'2026-11-29T10:00',to:'2026-11-29T11:00',state:'down',sourceRef:id(4),sourceType:'inspection',note:'Основание'};
const now=Date.parse('2026-11-30T00:00:00Z');
const c=buildObservationCommand(null,['recorded'],draft,choices,id(5),now)!;
if(c.action.kind!=='recorded')throw Error('invalid fixture');
const o=c.action.observation;
const raw={scope,observation:o,state:'recorded',version:1,roadworthiness:'not_assessed',eventId:c.eventId,
  events:[{...c.action,eventId:c.eventId,actorId:id(6),atMs:now}]};
test('explicit source choice, Moscow time and past completed interval required',()=>{
  assert.equal(o.toMs-o.fromMs,3600000);
  assert.equal(buildObservationCommand(null,['recorded'],draft,[],id(5),now),null);
  assert.equal(buildObservationCommand(null,['recorded'],{...draft,to:'2026-12-01T10:00'},choices,id(5),now),null);
  assert.equal(buildObservationCommand(null,[],draft,choices,id(5),now),null);
});
test('ack checks scope, exact event payload and version',()=>{
  assert.equal(verifyObservationAck(raw,scope,c)?.state,'recorded');
  assert.equal(verifyObservationAck({...raw,eventId:id(9)},scope,c),null);
  assert.equal(verifyObservationAck({...raw,observation:{...o,reason:'other'}},scope,c),null);
  assert.equal(decodeObservation(raw,{...scope,vehicleId:id(9)}),null);
});
test('separate confirmation and withdrawal permissions; stale version cannot be fabricated',()=>{
  const d=decodeObservation(raw,scope)!;
  const confirm={...draft,kind:'confirmed' as const};
  assert.equal(buildObservationCommand(d,['recorded'],confirm,choices,id(7),now),null);
  assert.equal(buildObservationCommand(d,['confirmed'],confirm,choices,id(7),now)?.expectedVersion,1);
  assert.equal(decodeObservation({...raw,state:'confirmed'},scope),null);
});
test('calendar selection is an exact scoped interval, page cannot contain foreign or out-of-period item',()=>{
  const r={organizationId:scope.organizationId,vehicleId:scope.vehicleId,fromMs:o.fromMs,toMs:o.toMs};
  const page={scope:r,after:null,items:[raw],nextAfter:null};
  assert.equal(decodeObservationPage(page,r,null)?.items.length,1);
  assert.equal(decodeObservationPage({...page,items:[{...raw,scope:{...scope,vehicleId:id(9)}}]},r,null),null);
  assert.equal(decodeObservationPage(page,{...r,toMs:r.toMs+1},null),null);
});
