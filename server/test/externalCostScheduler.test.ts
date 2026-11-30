import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {tickExternalCostSchedules} from '../src/services/externalCostScheduler.ts';

test('PG scheduled scan waits for coverage, advances once and stops on revoked access',async()=>{
  const t=await setup();
  try{
    const a=await t.db.one<{id:string}>(`insert into users(phone,roles,status) values('+79991140001',array['admin']::text[],'active') returning id`);
    const s=await t.db.one<{id:string}>(`insert into external_expense_scopes(accounting_key,service_key,currency,enabled,minimum_increase_minor,increase_bps)
      values('org-a','sms','RUB',true,1000,2000) returning id`);
    assert.ok(a&&s);
    await t.db.query('insert into external_expense_read_grants(scope_id,user_id,granted_by) values($1,$2,$2)',[s.id,a.id]);
    await t.db.query('insert into external_expense_alert_grants(scope_id,user_id,granted_by) values($1,$2,$2)',[s.id,a.id]);
    await t.db.query(`insert into external_expense_scan_schedules(scope_id,actor_id,window_days,cadence_days,next_end_day)
      values($1,$2,1,1,'2026-11-03')`,[s.id,a.id]);
    const now=()=>new Date('2026-11-03T12:00:00Z');
    assert.deepEqual(await tickExternalCostSchedules(t.db,now),{items:[]});
    await t.db.query('update external_expense_scan_schedules set enabled=true where scope_id=$1',[s.id]);
    assert.deepEqual(await tickExternalCostSchedules(t.db,now),{items:[{scopeId:s.id,outcome:'unknown'}]});
    assert.deepEqual(await tickExternalCostSchedules(t.db,now),{items:[]});
    for(const [date,posting,amount] of [['2026-11-01','billing:p1',10000],['2026-11-02','billing:p2',15000]] as const){
      await t.db.query(`insert into external_expense_facts(scope_id,accounting_key,operation_key,source_ref,accounting_day,state,category,kind,amount_minor)
        values($1,'org-a',$2,'synthetic-invoice',$3,'reconciled','variable','charge',$4)`,[s.id,posting,date,amount]);
      await t.db.query(`update external_expense_day_coverage set complete=true,reconciliation_ref='synthetic-reconciliation'
        where scope_id=$1 and accounting_day=$2::date`,[s.id,date]);
    }
    const later=()=>new Date('2026-11-03T12:16:00Z');
    const concurrent=await Promise.all([tickExternalCostSchedules(t.db,later),tickExternalCostSchedules(t.db,later)]);
    assert.equal(concurrent.flatMap(x=>x.items).filter(x=>x.outcome==='created').length,1);
    const cursor=await t.db.one<{endDay:string;lastDay:string}>(`select to_char(next_end_day,'YYYY-MM-DD') as "endDay",to_char(last_completed_end_day,'YYYY-MM-DD') as "lastDay"
      from external_expense_scan_schedules where scope_id=$1`,[s.id]);
    assert.deepEqual(cursor,{endDay:'2026-11-04',lastDay:'2026-11-03'});
    await t.db.query('update external_expense_alert_grants set revoked_at=now() where scope_id=$1 and user_id=$2',[s.id,a.id]);
    assert.deepEqual(await tickExternalCostSchedules(t.db,()=>new Date('2026-11-04T12:00:00Z')),{items:[{scopeId:s.id,outcome:'failed'}]});
    assert.equal((await t.db.one<{outcome:string}>(`select last_outcome as outcome from external_expense_scan_schedules where scope_id=$1`,[s.id]))?.outcome,'failed');
  }finally{await t.close();}
});
