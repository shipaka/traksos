import test from 'node:test';
import assert from 'node:assert/strict';
import {projectOrderCohort,type CohortOrder} from '../src/domain/opsOrderCohort.ts';
import {registerOpsOrderCohort} from '../src/http/opsOrderCohortRoutes.ts';
import {Router} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';
import {config} from '../src/config.ts';
const base:CohortOrder={id:'a',service:'tow',region:'lo',zone:'gat',hour:22,night:true,status:'no_performer',
  hadAbsence:true,acceptedAfterAbsence:false,currentReason:'no_response',dispatchStarted:true,currentlyWaiting:false};
const row=(id:string,p:Partial<CohortOrder>={}):CohortOrder=>({...base,id,...p});
test('current absence, historical absence with later acceptance and cancellation remain distinct',()=>{
  const r=projectOrderCohort([base,row('b',{status:'completed',acceptedAfterAbsence:true}),
    row('c',{status:'cancelled',hadAbsence:false,currentReason:null}),row('d',{status:'searching',currentlyWaiting:true})],false);
  assert.equal(r.status,'observed');if(r.status!=='observed')throw Error(r.reason);
  assert.equal(r.summary.total,4);assert.equal(r.summary.currentNoPerformer,1);
  assert.equal(r.summary.completed,1);assert.equal(r.summary.cancelled,1);
  assert.equal(r.summary.hadRecordedAbsence,3);assert.equal(r.summary.acceptedAfterRecordedAbsence,1);
  assert.equal(r.summary.waitingNow,1);assert.equal(r.summary.absence.no_response,1);
  assert.equal(r.byHour[22].total,4);assert.equal(r.regionalShortageConfirmed,false);
});
test('missing geography and reason do not infer region or shortage, shifts separate',()=>{
  const r=projectOrderCohort([base,row('b',{region:null,zone:'spb',currentReason:'bad'}),
    row('c',{night:false})],false);
  if(r.status!=='observed')throw Error(r.reason);
  assert.equal(r.unknownZone,1);assert.equal(r.summary.absence.unknown,1);assert.equal(r.byZone.length,3);
  assert.equal(r.byHour[0].total,0);
});
test('duplicate, truncation or contradictory evidence never yields misleading totals',()=>{
  assert.equal(projectOrderCohort([base,base],false).summary,null);
  assert.equal(projectOrderCohort([],true).summary,null);
  assert.equal(projectOrderCohort([row('a',{hadAbsence:false,acceptedAfterAbsence:true})],false).summary,null);
});
test('default-off and admin-only read route',()=>{
  const r=new Router();registerOpsOrderCohort(r,{driver:'pg'} as Db);
  assert.ok(r.match('GET','/api/admin/demand/cohort/availability'));
  assert.equal(r.match('POST','/api/admin/demand/cohort'),null);
  const a=new Router();registerOpsOrderCohort(a,{driver:'pg'} as Db,true);
  if(!config.sandboxInstance)assert.deepEqual(a.match('POST','/api/admin/demand/cohort')?.route.auth,['admin']);
});
