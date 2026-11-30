import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {scanExternalCostAlert,updateExternalCostAlert} from '../src/services/externalCostAlertCases.ts';

const scope={accountingKey:'org-a',serviceKey:'sms',currency:'RUB'};
const input={...scope,baselineStartDay:'2026-11-01',baselineEndDay:'2026-11-02',currentStartDay:'2026-11-02',currentEndDay:'2026-11-03'};
const now=()=>new Date('2026-11-03T12:00:00Z');
const status=(n:number)=>(e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===n;

test('PG alert lifecycle deduplicates scans, requires explicit scope grants and preserves history',async()=>{
  const t=await setup();
  try{
    const a=await t.db.one<{id:string}>(`insert into users(phone,roles,status) values('+79991130001',array['admin']::text[],'active') returning id`);
    const b=await t.db.one<{id:string}>(`insert into users(phone,roles,status) values('+79991130002',array['admin']::text[],'active') returning id`);
    const s=await t.db.one<{id:string}>(`insert into external_expense_scopes(accounting_key,service_key,currency,enabled,minimum_increase_minor,increase_bps)
      values('org-a','sms','RUB',true,1000,2000) returning id`);
    assert.ok(a&&b&&s);
    const actor:AuthUser={id:a.id,phone:'',name:null,roles:['admin'],status:'active',owner_id:null};
    await t.db.query('insert into external_expense_read_grants(scope_id,user_id,granted_by) values($1,$2,$2)',[s.id,a.id]);
    await assert.rejects(scanExternalCostAlert(t.db,actor,input,now),status(403));
    await t.db.query('insert into external_expense_alert_grants(scope_id,user_id,granted_by) values($1,$2,$2)',[s.id,a.id]);
    assert.equal((await scanExternalCostAlert(t.db,actor,input,now)).status,'unknown');
    for(const [date,posting,amount] of [['2026-11-01','billing:p1',10000],['2026-11-02','billing:p2',15000]] as const){
      await t.db.query(`insert into external_expense_facts(scope_id,accounting_key,operation_key,source_ref,accounting_day,state,category,kind,amount_minor)
        values($1,'org-a',$2,'synthetic-invoice',$3,'reconciled','variable','charge',$4)`,[s.id,posting,date,amount]);
      await t.db.query(`update external_expense_day_coverage set complete=true,reconciliation_ref='synthetic-reconciliation'
        where scope_id=$1 and accounting_day=$2::date`,[s.id,date]);
    }
    const created=await scanExternalCostAlert(t.db,actor,input,now);
    assert.equal(created.status,'created');
    assert.equal(created.alert.revision,1);
    const id=created.alert.id;
    assert.equal((await scanExternalCostAlert(t.db,actor,input,now)).status,'unchanged');
    const cmd={id,expectedRevision:1,action:'assign' as const,responsibleId:b.id,reason:'Responsible accounting review'};
    await assert.rejects(updateExternalCostAlert(t.db,actor,scope,cmd),status(403));
    await t.db.query('insert into external_expense_read_grants(scope_id,user_id,granted_by) values($1,$2,$3)',[s.id,b.id,a.id]);
    const assigned=await updateExternalCostAlert(t.db,actor,scope,cmd);
    assert.equal(assigned.responsibleId,b.id);
    assert.equal(assigned.revision,2);
    await assert.rejects(updateExternalCostAlert(t.db,actor,scope,{id,expectedRevision:1,action:'resolve',reason:'Review completed manually'}),status(409));
    const ack=await updateExternalCostAlert(t.db,actor,scope,{id,expectedRevision:2,action:'acknowledge',reason:'Review accepted manually'});
    assert.equal(ack.state,'acknowledged');
    await t.db.query(`insert into external_expense_facts(scope_id,accounting_key,operation_key,source_ref,accounting_day,state,category,kind,amount_minor)
      values($1,'org-a','billing:p3','synthetic-invoice','2026-11-02','reconciled','variable','charge',2000)`,[s.id]);
    assert.equal((await scanExternalCostAlert(t.db,actor,input,now)).status,'unknown');
    await t.db.query(`update external_expense_day_coverage set complete=true,reconciliation_ref='synthetic-reconciliation-2'
      where scope_id=$1 and accounting_day='2026-11-02'`,[s.id]);
    const changed=await scanExternalCostAlert(t.db,actor,input,now);
    assert.equal(changed.status,'updated');
    assert.equal(changed.alert.id,id);
    assert.equal(changed.alert.state,'acknowledged');
    assert.equal(changed.alert.revision,4);
    const closed=await updateExternalCostAlert(t.db,actor,scope,{id,expectedRevision:4,action:'resolve',reason:'Review completed manually'});
    assert.equal(closed.state,'resolved');
    const repeat=await scanExternalCostAlert(t.db,actor,input,now);
    assert.equal(repeat.status,'unchanged');
    assert.equal(repeat.alert.state,'resolved');
    const reopened=await updateExternalCostAlert(t.db,actor,scope,{id,expectedRevision:5,action:'reopen',reason:'Further accounting review'});
    assert.equal(reopened.state,'open');
    assert.equal(reopened.revision,6);
    const inbox=await t.db.query<{data:unknown;body:string}>("select data,body from notifications where user_id=$1 and kind='external_cost_review'",[b.id]);
    assert.equal(inbox.length,3); // assignment, changed observation, reopen; not duplicate scan
    assert.doesNotMatch(JSON.stringify(inbox),/synthetic-invoice|15000|billing:p1/);
    const audit=await t.db.query<{action:string}>('select action from external_expense_alert_history where alert_id=$1 order by revision',[id]);
    assert.deepEqual(audit.map(x=>x.action),['observed','assign','acknowledge','changed','resolve','reopen']);
    await assert.rejects(t.db.query('delete from external_expense_alert_history where alert_id=$1',[id]));
  }finally{await t.close();}
});
