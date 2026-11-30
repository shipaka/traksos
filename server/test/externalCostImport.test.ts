import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {importExternalExpenseDay,confirmExternalExpenseDay,type ImportInput} from '../src/services/externalCostImport.ts';
import type {AuthUser} from '../src/http/router.ts';
import {buildExpenseManifest} from '../src/domain/externalCostManifest.ts';

const now=()=>new Date('2026-11-03T12:00:00Z');
const base={accountingKey:'org-a',serviceKey:'sms',currency:'RUB',day:'2026-11-01',reason:'Synthetic source reconciliation'};
const p:ImportInput['postings'][number]={operationKey:'billing:p1',sourceRef:'synthetic-invoice',state:'pending',category:'variable',kind:'charge',amountMinor:10000};
const status=(n:number)=>(e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===n;

test('controlled import is atomic, scoped, idempotent and invalidates certified coverage',async()=>{
  const t=await setup();
  try{
    const u=await t.db.one<{id:string}>(`insert into users(phone,roles,status) values('+79991120001',array['admin']::text[],'active') returning id`);
    const scope=await t.db.one<{id:string}>(`insert into external_expense_scopes(accounting_key,service_key,currency,enabled)
      values('org-a','sms','RUB',true) returning id`);
    assert.ok(u&&scope);
    const actor:AuthUser={id:u.id,phone:'',name:null,roles:['admin'],status:'active',owner_id:null};
    const first={...base,batchKey:'import-1',postings:[p]};
    await t.db.query('insert into external_expense_read_grants(scope_id,user_id,granted_by) values($1,$2,$2)',[scope.id,u.id]);
    await assert.rejects(importExternalExpenseDay(t.db,actor,first,now),status(403));
    await t.db.query('insert into external_expense_write_grants(scope_id,user_id,granted_by) values($1,$2,$2)',[scope.id,u.id]);
    const initial=await importExternalExpenseDay(t.db,actor,first,now);
    assert.deepEqual(initial,{inserted:1,promoted:0,unchanged:0,revision:1,complete:false});
    assert.deepEqual(await importExternalExpenseDay(t.db,actor,first,now),initial);
    await assert.rejects(importExternalExpenseDay(t.db,actor,{...first,postings:[{...p,amountMinor:2}]},now),status(409));
    const manifest=buildExpenseManifest(base,[{...p,state:'reconciled'}]);
    assert.ok(manifest);
    const cert={...base,batchKey:'cert-1',expectedRevision:1,reconciliationRef:'synthetic-check',manifest,usage:null};
    await assert.rejects(confirmExternalExpenseDay(t.db,actor,cert,now),status(409));
    const promoted=await importExternalExpenseDay(t.db,actor,{...base,batchKey:'promote-1',postings:[{...p,state:'reconciled'}]},now);
    assert.equal(promoted.promoted,1);
    assert.equal(promoted.revision,2);
    await assert.rejects(confirmExternalExpenseDay(t.db,actor,cert,now),status(409));
    await assert.rejects(confirmExternalExpenseDay(t.db,actor,{...cert,expectedRevision:2,manifest:{...manifest,chargesMinor:999}},now),status(409));
    const confirmed=await confirmExternalExpenseDay(t.db,actor,{...cert,expectedRevision:2},now);
    assert.deepEqual(confirmed,{revision:3,complete:true});
    await assert.rejects(importExternalExpenseDay(t.db,actor,{...base,batchKey:'bad-edit',postings:[{...p,state:'reconciled',amountMinor:5}]},now),status(409));
    await assert.rejects(t.db.query('delete from external_expense_facts where accounting_key=$1',['org-a']));
    // A later credit is a new posting, not a rewrite. Coverage becomes unknown again.
    const credit={...p,operationKey:'billing:credit1',kind:'credit' as const,state:'reconciled' as const,amountMinor:1000};
    const changed=await importExternalExpenseDay(t.db,actor,{...base,batchKey:'credit-1',postings:[credit]},now);
    assert.deepEqual(changed,{inserted:1,promoted:0,unchanged:0,revision:4,complete:false});
    const day=await t.db.one<{complete:boolean;revision:string}>('select complete,revision from external_expense_day_coverage where scope_id=$1',[scope.id]);
    assert.equal(day?.complete,false);
    assert.equal(Number(day?.revision),4);
    // Retrying an old confirmation returns its historical result; does not re-certify.
    assert.deepEqual(await confirmExternalExpenseDay(t.db,actor,{...cert,expectedRevision:2},now),confirmed);
    assert.equal((await t.db.one<{complete:boolean}>('select complete from external_expense_day_coverage where scope_id=$1',[scope.id]))?.complete,false);
    const audit=await t.db.query<{action:string;changes:unknown}>('select action,changes from external_expense_import_audit where scope_id=$1',[scope.id]);
    assert.equal(audit.length,4);
    assert.match(JSON.stringify(audit),/"before"/);
    await assert.rejects(t.db.query('delete from external_expense_import_audit where scope_id=$1',[scope.id]));
    await t.db.query('update external_expense_write_grants set revoked_at=now() where scope_id=$1 and user_id=$2',[scope.id,u.id]);
    await assert.rejects(importExternalExpenseDay(t.db,actor,first,now),status(403));
  }finally{await t.close();}
});

test('invalid input rejected without touching storage',async()=>{
  const actor:AuthUser={id:'x',phone:'',name:null,roles:['admin'],status:'active',owner_id:null};
  const db={} as import('../src/db/index.ts').Db;
  for(const postings of [[],[p,p],[{...p,amountMinor:-1}]])
    await assert.rejects(importExternalExpenseDay(db,actor,{...base,batchKey:'bad',postings},now),status(400));
  await assert.rejects(confirmExternalExpenseDay(db,actor,{...base,batchKey:'bad',expectedRevision:0,reconciliationRef:'unverified:fake',manifest:buildExpenseManifest(base,[])!,usage:null},now),status(400));
});
