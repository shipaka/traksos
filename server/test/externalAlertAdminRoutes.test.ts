import test from 'node:test';
import assert from 'node:assert/strict';
import {Router} from '../src/http/router.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {config} from '../src/config.ts';
import {registerExternalAlertAdminRoutes} from '../src/http/externalAlertAdminRoutes.ts';
import {listExternalCostAlerts,listExternalCostAssignees} from '../src/services/externalCostAlertAdminRead.ts';
const actor:AuthUser={id:'a',phone:'',name:null,roles:['admin'],status:'active',owner_id:null};
const scope={accountingKey:'org',serviceKey:'sms',currency:'RUB'};
const id='external_cost_'+'a'.repeat(64);
function fixture(responses:unknown[],rows:unknown[]){
  const calls:string[]=[];let i=0;
  const q:Queryable={async one<T>(sql:string){calls.push(sql);return responses[i++] as T|null;},
    async query<T>(sql:string){calls.push(sql);return rows as T[];}};
  const db:Db={...q,tx:fn=>fn(q),driver:'pg',exec:async()=>{},close:async()=>{}};
  return {db,calls};
}
test('route gates separate read and manage; no scan or monetary route',()=>{
  const r=new Router();registerExternalAlertAdminRoutes(r,{} as Db,true,false);
  assert.equal(!!r.match('GET','/api/admin/external-costs/alerts'),!config.sandboxInstance);
  assert.equal(r.match('POST','/api/admin/external-costs/alerts/'+id+'/action'),null);
  const m=new Router();registerExternalAlertAdminRoutes(m,{} as Db,true,true);
  assert.equal(!!m.match('POST','/api/admin/external-costs/alerts/'+id+'/action'),!config.sandboxInstance);
  assert.equal(m.match('POST','/api/admin/external-costs/alerts/scan'),null);
});
test('revoked assignee is redacted, canonical observation allowlisted, bounded cursor',async()=>{
  if(config.sandboxInstance)return;
  const row={id,state:'open',revision:2,responsibleId:'revoked-user',responsibleActive:false,
    observation:{kind:'increase',currency:'RUB',baselineMinor:10,currentMinor:20,deltaMinor:10,growthBps:10000,private:'secret'}};
  const {db,calls}=fixture([{id:'a'},{id:'s'},{scope_id:'s'},null],[row,{...row,id:'external_cost_'+'b'.repeat(64)}]);
  const result=await listExternalCostAlerts(db,actor,scope,'all',1);
  assert.equal(result.nextCursor,id);assert.equal(result.canManage,false);
  assert.equal(result.items[0].assignment,'access_revoked');assert.equal(result.items[0].responsibleId,null);
  assert.doesNotMatch(JSON.stringify(result),/revoked-user|secret/);
  assert.match(calls[2],/revoked_at is null/);assert.match(calls[4],/c.scope_id=\$1/);
});
test('missing read or management grants deny before accessing cases or assignees',async()=>{
  if(config.sandboxInstance)return;
  const missing=fixture([{id:'a'},{id:'s'},null],[]);
  await assert.rejects(listExternalCostAlerts(missing.db,actor,scope),{status:403});
  assert.equal(missing.calls.length,3);
  const readOnly=fixture([{id:'a'},{id:'s'},{scope_id:'s'},null],[]);
  await assert.rejects(listExternalCostAssignees(readOnly.db,actor,scope),{status:403});
  assert.equal(readOnly.calls.length,4);
});
