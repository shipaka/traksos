import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import type {Queryable} from '../src/db/index.ts';
import {ExternalCostPgSource} from '../src/services/externalCostPgSource.ts';
import {readExternalCostAdmin, type ExternalCostQuery} from '../src/services/externalCostAdminRead.ts';
import type {AuthUser} from '../src/http/router.ts';

const input:ExternalCostQuery={
  accountingKey:'org-a',serviceKey:'sms',currency:'RUB',
  baselineStartDay:'2026-11-01',baselineEndDay:'2026-11-02',
  currentStartDay:'2026-11-02',currentEndDay:'2026-11-03',
};
const now=()=>new Date('2026-11-03T12:00:00Z');

test('source rejects oversized or malformed result rather than reporting partial totals',async()=>{
  const base={accountingKey:'org-a',serviceKey:'sms',currency:'RUB',
    minimumIncreaseMinor:null,increaseBps:null,baselineFacts:[],currentFacts:[],baselineCoverage:[],currentCoverage:[]};
  const source=new ExternalCostPgSource();
  for(const row of [{...base,currentFacts:new Array(100001).fill(null)},{...base,baselineCoverage:null}]){
    const q={one:async()=>row} as unknown as Queryable;
    assert.deepEqual(await source.readAuthorizedSnapshot(q,'actor',input),{status:'unavailable'});
  }
});

test('PG own expense source enforces grants, exact scope and canonical posting uniqueness',async()=>{
  const t=await setup();
  try{
    const a=await t.db.one<{id:string}>(`insert into users(phone,roles,status) values('+79991110001',array['admin']::text[],'active') returning id`);
    const b=await t.db.one<{id:string}>(`insert into users(phone,roles,status) values('+79991110002',array['admin']::text[],'active') returning id`);
    assert.ok(a&&b);
    const actor:AuthUser={id:a.id,phone:'',roles:['admin'],status:'active',name:null,owner_id:null};
    const scope=await t.db.one<{id:string}>(`insert into external_expense_scopes(accounting_key,service_key,currency,enabled,minimum_increase_minor,increase_bps)
      values('org-a','sms','RUB',true,1000,2000) returning id`);
    const other=await t.db.one<{id:string}>(`insert into external_expense_scopes(accounting_key,service_key,currency,enabled)
      values('org-a','bank','RUB',true) returning id`);
    assert.ok(scope&&other);
    const source=new ExternalCostPgSource();
    assert.deepEqual(await source.readAuthorizedSnapshot(t.db,a.id,input),{status:'denied'});
    await t.db.query('insert into external_expense_read_grants(scope_id,user_id,granted_by) values($1,$2,$2)',[scope.id,a.id]);
    assert.deepEqual(await source.readAuthorizedSnapshot(t.db,b.id,input),{status:'denied'});
    assert.deepEqual(await source.readAuthorizedSnapshot(t.db,a.id,{...input,serviceKey:'bank'}),{status:'denied'});
    const empty=await readExternalCostAdmin(t.db,source,actor,input,now);
    assert.equal(empty.status,'report');
    assert.deepEqual(empty.baseline,{status:'unknown',reason:'coverage_gap'});
    for(const [date,posting,amount] of [['2026-11-01','billing:p1',10000],['2026-11-02','billing:p2',15000]] as const){
      await t.db.query(`insert into external_expense_facts(scope_id,accounting_key,operation_key,source_ref,accounting_day,state,category,kind,amount_minor)
        values($1,'org-a',$2,'synthetic-invoice',$3,'reconciled','variable','charge',$4)`,[scope.id,posting,date,amount]);
      await t.db.query(`insert into external_expense_day_coverage(scope_id,accounting_day,complete,reconciliation_ref,usage_unit,usage_count)
        values($1,$2,true,'synthetic-reconciliation','message',100) on conflict(scope_id,accounting_day) do update set complete=true,reconciliation_ref=excluded.reconciliation_ref,usage_unit=excluded.usage_unit,usage_count=excluded.usage_count`,[scope.id,date]);
    }
    await assert.rejects(t.db.query(`insert into external_expense_facts(scope_id,accounting_key,operation_key,source_ref,accounting_day,state,category,kind,amount_minor)
      values($1,'org-a','billing:p1','synthetic-invoice','2026-11-02','reconciled','fixed','charge',1)`,[other.id]));
    const report=await readExternalCostAdmin(t.db,source,actor,input,now);
    assert.equal(report.status,'report');
    assert.equal(report.anomaly.status,'increase');
    assert.equal(report.current.status,'complete');
    assert.equal(report.current.window.amountMinor,15000);
    assert.doesNotMatch(JSON.stringify(report),/synthetic-invoice|billing:p1|synthetic-reconciliation/);
    await t.db.query('update external_expense_read_grants set revoked_at=now() where scope_id=$1 and user_id=$2',[scope.id,a.id]);
    assert.deepEqual(await source.readAuthorizedSnapshot(t.db,a.id,input),{status:'denied'});
  }finally{await t.close();}
});
