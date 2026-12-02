import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import {listExternalCostAlerts,readExternalCostAlert,readExternalCostAlertHistory} from '../src/services/externalCostAlertRead.ts';
import {readOwnerAttentionExternalCosts} from '../src/services/ownerAttentionExternalCosts.ts';
import {registerExternalCostAlertRoutes} from '../src/http/externalCostAlertRoutes.ts';

const scope={accountingKey:'org-a',serviceKey:'sms',currency:'RUB'};
const status=(n:number)=>(e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===n;

test('PG alert reads isolate scopes, hide money from queue and require manage for history',async()=>{
  const t=await setup();
  try{
    const a=await t.db.one<{id:string}>(`insert into users(phone,roles,status) values('+79991150001',array['admin']::text[],'active') returning id`);
    const s=await t.db.one<{id:string}>(`insert into external_expense_scopes(accounting_key,service_key,currency,enabled)
      values('org-a','sms','RUB',true) returning id`);
    const other=await t.db.one<{id:string}>(`insert into external_expense_scopes(accounting_key,service_key,currency,enabled)
      values('org-b','sms','RUB',true) returning id`);
    assert.ok(a&&s&&other);
    const actor:AuthUser={id:a.id,phone:'',name:null,roles:['admin'],status:'active',owner_id:null};
    const active='external_cost_'+'a'.repeat(64),closed='external_cost_'+'b'.repeat(64),foreign='external_cost_'+'c'.repeat(64);
    for(const [id,scopeId,state] of [[active,s.id,'acknowledged'],[closed,s.id,'resolved'],[foreign,other.id,'open']]){
      await t.db.query(`insert into external_expense_alert_cases(id,scope_id,baseline_start,baseline_end,current_start,current_end,policy,observation,state)
        values($1,$2,'2026-11-01','2026-11-02','2026-11-02','2026-11-03','{}','{"deltaMinor":5000}',$3)`,[id,scopeId,state]);
    }
    await assert.rejects(listExternalCostAlerts(t.db,actor,scope),status(403));
    await t.db.query('insert into external_expense_read_grants(scope_id,user_id,granted_by) values($1,$2,$2)',[s.id,a.id]);
    assert.deepEqual((await listExternalCostAlerts(t.db,actor,scope)).items.map(x=>x.id),[active]);
    assert.equal((await listExternalCostAlerts(t.db,actor,scope,'all',1)).truncated,true);
    await assert.rejects(readExternalCostAlert(t.db,actor,scope,foreign),status(404));
    await assert.rejects(listExternalCostAlerts(t.db,actor,{...scope,accountingKey:'org-b'}),status(403));
    const detail=await readExternalCostAlert(t.db,actor,scope,active);
    assert.deepEqual(detail.observation,{deltaMinor:5000});
    const queue=await readOwnerAttentionExternalCosts(t.db,actor);
    assert.equal(queue.coverage,'complete');
    assert.deepEqual(queue.records.map(x=>x.id),[active]);
    assert.equal(queue.records[0].state,'open');
    assert.doesNotMatch(JSON.stringify(queue),/deltaMinor|responsibleId|policy/);
    await assert.rejects(readExternalCostAlertHistory(t.db,actor,scope,active),status(403));
    await t.db.query('insert into external_expense_alert_grants(scope_id,user_id,granted_by) values($1,$2,$2)',[s.id,a.id]);
    await t.db.query(`insert into external_expense_alert_history(alert_id,revision,actor_id,action,reason,after_value)
      values($1,1,$2,'observed','Synthetic review reason','{"private":true}')`,[active,a.id]);
    const history=await readExternalCostAlertHistory(t.db,actor,scope,active);
    assert.equal(history.items.length,1);
    assert.doesNotMatch(JSON.stringify(history),/private/);
    await t.db.query('update external_expense_read_grants set revoked_at=now() where scope_id=$1 and user_id=$2',[s.id,a.id]);
    await assert.rejects(readExternalCostAlert(t.db,actor,scope,active),status(403));
  }finally{await t.close();}
});

test('registrar exposes only scoped read/review routes, with opt-in flags',async()=>{
  const r=new Router();
  registerExternalCostAlertRoutes(r,{} as import('../src/db/index.ts').Db,()=>({read:false,review:false}));
  const path='/api/admin/external-cost-alerts';
  const read=r.match('GET',path);
  assert.deepEqual(read?.route.auth,['admin']);
  assert.throws(()=>read?.route.handler({}),status(403));
  const review=r.match('POST',path+'/x/review');
  assert.deepEqual(review?.route.auth,['admin']);
  assert.throws(()=>review?.route.handler({}),status(403));
  assert.equal(r.match('POST',path),null);
  assert.equal(r.match('DELETE',path+'/x'),null);
});
