import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {incidentQuery,initialIncidentFilters,parseIncidentList,parseIncidentDetail}
  from '../../web/src/screens/adminOperationIncidentView.ts';
const id='12345678-1234-5678-9012-1234567890ab';
const at='2026-11-29T12:00:00.000Z';
const op={correlationId:id,component:'payments',operationKind:'financial',outcome:'unknown',disposition:'reconcile',
  startedAt:at,deadlineAt:at,updatedAt:at,retriesCompleted:0,retryNotBefore:null};
const list={scope:'open',coverage:'registered_operations_only',items:[op],truncated:false};
test('incident filters are explicit, bounded and exact',()=>{
  const q=new URLSearchParams(incidentQuery({...initialIncidentFilters,correlationId:' '+id.toUpperCase()+' ',component:'payments'}));
  assert.equal(q.get('scope'),'open');assert.equal(q.get('limit'),'50');assert.equal(q.get('correlationId'),id);
  for(const limit of [0,201,1.5,NaN])assert.throws(()=>incidentQuery({...initialIncidentFilters,limit}));
  assert.throws(()=>incidentQuery({...initialIncidentFilters,correlationId:'abc'}),/UUID/);
});
test('incident list rejects invalid coverage, wrong scope, duplicate and mismatched records',()=>{
  assert.equal(parseIncidentList(list,initialIncidentFilters).items[0].disposition,'reconcile');
  assert.equal(parseIncidentList({...list,items:[]},initialIncidentFilters).items.length,0);
  for(const invalid of [{...list,coverage:'all'},{...list,scope:'history'},{...list,items:[op,op]},
    {...list,truncated:'false'},{...list,items:[{...op,disposition:'none'}]},
    {...list,items:[{...op,disposition:'schedule_retry'}]},{...list,items:[{...op,updatedAt:'bad'}]}])
    assert.throws(()=>parseIncidentList(invalid,initialIncidentFilters));
  assert.throws(()=>parseIncidentList(list,{...initialIncidentFilters,component:'sms'}));
  assert.throws(()=>parseIncidentList(list,{...initialIncidentFilters,correlationId:'00000000-0000-0000-0000-000000000000'}));
});
test('detail binds exact correlation and does not display raw unknown provider reason',()=>{
  const event={eventId:'00000000-0000-0000-0000-000000000001',occurredAt:at,kind:'deadline_elapsed',reason:'untrusted private string'};
  const data={operation:op,events:[event],truncated:false};
  const result=parseIncidentDetail(data,id);
  assert.equal(result.events[0].reason,'Причина не классифицирована');
  assert.ok(!JSON.stringify(result).includes(event.reason));
  assert.throws(()=>parseIncidentDetail(data,event.eventId));
  assert.throws(()=>parseIncidentDetail({...data,events:[event,event]},id));
});
test('mounted read-only incident UI fences old sessions and keeps coverage explicit',()=>{
  const src=readFileSync(new URL('../../web/src/screens/adminOperationIncidents.tsx',import.meta.url),'utf8');
  const parent=readFileSync(new URL('../../web/src/screens/adminDiagnostics.tsx',import.meta.url),'utf8');
  assert.match(parent,/<AdminOperationIncidents\s*\/>/);
  assert.match(src,/api<unknown>\('GET'/);
  assert.match(src,/generation\.current===ticket/);
  assert.match(src,/getToken\(\)===token/);
  assert.match(src,/traksos-auth-external-change/);
  assert.match(src,/Пустая выборка не означает отсутствие сбоев/);
});

test('monitor status never converts absent or incomplete evidence into global health',()=>{
  const parsed=(monitor:unknown)=>parseIncidentList({...list,monitor},initialIncidentFilters).monitor;
  assert.equal(parsed(undefined).state,'unknown');
  assert.equal(parsed({state:'not_configured',inFlight:false,last:null}).state,'not_configured');
  assert.equal(parsed({state:'sandbox_pilot',inFlight:true,last:null}).inFlight,true);
  const last={state:'short_batch',processed:1,completedBatches:1,observedAtMs:1000};
  assert.equal(parsed({state:'sandbox_pilot',inFlight:false,last}).last?.processed,1);
  for(const bad of [{state:'healthy',inFlight:false,last:null},{state:'not_configured',inFlight:true,last:null},
    {state:'sandbox_pilot',inFlight:false,last:{...last,processed:101}},
    {state:'sandbox_pilot',inFlight:false,last:{...last,state:'batch_budget'}},
    {state:'sandbox_pilot',inFlight:false,last:{...last,observedAtMs:null}}])
    assert.throws(()=>parsed(bad));
});

test('filtered incident totals are exact when present and never inferred for old servers',()=>{
  const filters={...initialIncidentFilters,limit:1};
  assert.equal(parseIncidentList(list,filters).matchingCount,null);
  assert.equal(parseIncidentList({...list,matchingCount:1},filters).matchingCount,1);
  assert.equal(parseIncidentList({...list,matchingCount:5,truncated:true},filters).matchingCount,5);
  assert.equal(parseIncidentList({...list,items:[],matchingCount:0},filters).matchingCount,0);
  for(const data of [{...list,matchingCount:0},{...list,matchingCount:2},
    {...list,matchingCount:1,truncated:true},{...list,matchingCount:-1},
    {...list,matchingCount:'1'},{...list,matchingCount:1.5},
    {...list,items:[],truncated:true},{...list,matchingCount:Number.MAX_SAFE_INTEGER+1}]){
    assert.throws(()=>parseIncidentList(data,filters));
  }
});
