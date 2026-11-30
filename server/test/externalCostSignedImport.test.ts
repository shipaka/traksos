import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {buildExpenseManifest} from '../src/domain/externalCostManifest.ts';
import type {SignedExpensePayload,ExpenseExportTrust} from '../src/domain/externalCostSignedPackage.ts';
import {ingestSignedExternalExpenseDay} from '../src/services/externalCostSignedImport.ts';

const status=(n:number)=>(e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===n;
test('PG signed import requires write grant, preserves idempotency and rejects stale certification',async()=>{
  const t=await setup();
  try{
    const u=await t.db.one<{id:string}>(`insert into users(phone,roles,status) values('+79991170001',array['admin']::text[],'active') returning id`);
    const s=await t.db.one<{id:string}>(`insert into external_expense_scopes(accounting_key,service_key,currency,enabled)
      values('org-a','sms','RUB',true) returning id`);
    assert.ok(u&&s);
    const actor:AuthUser={id:u.id,phone:'',name:null,roles:['admin'],status:'active',owner_id:null};
    const scope={accountingKey:'org-a',serviceKey:'sms',currency:'RUB'},day='2026-11-01';
    const {publicKey,privateKey}=generateKeyPairSync('ed25519');
    const trust:ExpenseExportTrust={enabled:true,publicKey,sourceId:'accounting',keyId:'key-1',scope};
    const postings:SignedExpensePayload['postings']=[{operationKey:'billing:p1',sourceRef:'invoice-1',state:'reconciled',category:'variable',kind:'charge',amountMinor:10000}];
    const p:SignedExpensePayload={version:'external-expense-day-v1',sourceId:'accounting',keyId:'key-1',packageId:'daily-1',scope,day,postings,
      manifest:buildExpenseManifest({...scope,day},postings)!,usage:null};
    const now=()=>new Date('2026-11-03T12:00:00Z');
    const run=(payload:SignedExpensePayload)=>{
      const bytes=Buffer.from(JSON.stringify(payload));
      return ingestSignedExternalExpenseDay(t.db,actor,bytes,sign(null,bytes,privateKey),trust,now);
    };
    await assert.rejects(run(p),status(403));
    await t.db.query('insert into external_expense_write_grants(scope_id,user_id,granted_by) values($1,$2,$2)',[s.id,u.id]);
    const first=await run(p);
    assert.deepEqual(first.confirmationReceipt,{revision:2,complete:true});
    assert.deepEqual(await run(p),first);
    await assert.rejects(run({...p,usage:{unit:'message',count:10}}),status(409));
    await t.db.query(`insert into external_expense_facts(scope_id,accounting_key,operation_key,source_ref,accounting_day,state,category,kind,amount_minor)
      values($1,'org-a','billing:p2','invoice-2',$2::date,'reconciled','variable','charge',500)`,[s.id,day]);
    assert.deepEqual(await run(p),first);
    assert.equal((await t.db.one<{complete:boolean}>('select complete from external_expense_day_coverage where scope_id=$1',[s.id]))?.complete,false);
    await assert.rejects(run({...p,packageId:'daily-stale'}),status(409));
    assert.equal((await t.db.one<{complete:boolean}>('select complete from external_expense_day_coverage where scope_id=$1',[s.id]))?.complete,false);
    const emptyDay='2026-11-02';
    const empty=await run({...p,packageId:'empty',day:emptyDay,postings:[],manifest:buildExpenseManifest({...scope,day:emptyDay},[])!});
    assert.equal(empty.importReceipt,null);
    assert.deepEqual(empty.confirmationReceipt,{revision:1,complete:true});
  }finally{await t.close();}
});
