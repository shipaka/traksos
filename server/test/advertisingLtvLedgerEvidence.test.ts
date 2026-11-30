import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import type {Queryable} from '../src/db/index.ts';
import type {ObservedLtvScope} from '../src/services/advertisingObservedLtvReport.ts';
import {readAdvertisingLtvLedgerEvidence as read,createPartialLtvLedgerFinanceReader} from '../src/services/advertisingLtvLedgerEvidence.ts';

const id='3b241101-e2bb-4255-8caf-4136c566a962';
const payer='8a241101-e2bb-4255-8caf-4136c566a962';
const foreign='9a241101-e2bb-4255-8caf-4136c566a962';
const scope:ObservedLtvScope={cohortFrom:'2026-09-01',cohortToExclusive:'2026-10-01',
  observedToExclusive:'2026-11-30',policyId:'fixture-v1',currency:'RUB'};
const member={payerId:payer,bucket:id,acquiredAt:'2026-09-10T12:00:00.000Z'};
const fixture={scope,campaignIds:[id],members:[member]};
const entry={entryId:'1',payerId:payer,kind:'fee',amount:'1000',paymentMethod:'invoice',
  orderBeforeAcquisition:false,paymentLinked:true,paymentMatchesOrder:true,provider:'fixture-bank'};
const queryable=(entries:unknown[]):Queryable=>({
  query:async <T>()=>entries as T[],one:async()=>null,
});

test('reject duplicate and out-of-scope payer evidence before any query',async()=>{
  let calls=0;
  const q:Queryable={query:async()=>{calls++;return [];},one:async()=>null};
  for(const raw of [{...fixture,members:[member,{...member,bucket:'direct'}]},
    {...fixture,members:[{...member,bucket:foreign}]},
    {...fixture,members:[{...member,acquiredAt:'2026-10-01T00:00:00.000Z'}]},
    {...fixture,members:[{...member,acquiredAt:'2026-09-31T12:00:00.000Z'}]},
    {...fixture,campaignIds:[id,id]},
    {...fixture,scope:{...scope,policyId:'other'}}])
    await assert.rejects(read(q,scope,raw),/Invalid LTV ledger|Duplicate LTV ledger/);
  assert.deepEqual(await read(q,scope,{...fixture,members:[]}),{scope,rows:[]});
  assert.equal(calls,0);
});

test('classify signed postings conservatively and never promote candidates to confirmed income',async()=>{
  const entries=[entry,{...entry,entryId:'2',kind:'refund',amount:'-250'},
    {...entry,entryId:'3',kind:'adjustment',amount:'-10'},
    {...entry,entryId:'4',provider:'mock'},
    {...entry,entryId:'5',paymentLinked:false,paymentMatchesOrder:false,provider:null},
    {...entry,entryId:'6',orderBeforeAcquisition:true},
    {...entry,entryId:'7',paymentMatchesOrder:false},
    {...entry,entryId:'8',kind:'refund',amount:'100'},
    {...entry,entryId:'9',paymentMethod:'cash'}];
  const q=queryable(entries);
  assert.deepEqual(await read(q,scope,fixture),{scope,rows:[{bucket:id,
    candidateFeeKopecks:'1000',candidateRefundKopecks:'-250',candidatePostings:2,
    unclassifiedPostings:6,knownMockPostings:1,bankReceiptConfirmed:false,coverage:'partial'}]});
  const finance=createPartialLtvLedgerFinanceReader(async()=>fixture);
  assert.deepEqual(await finance(q,scope),{scope,rows:[{bucket:id,
    payingCustomers:null,netCommissionKopecks:null,financeCoverage:'partial'}]});
  for(const invalid of [[entry,entry],[{...entry,payerId:foreign}],[{...entry,amount:'1e3'}]])
    await assert.rejects(read(queryable(invalid),scope,fixture),/Invalid LTV ledger evidence row/);
  await assert.rejects(read(queryable(Array(10001).fill(entry)),scope,fixture),/exceeds report limit/);
});

test('actual PostgreSQL source uses historical payer and exclusive UTC cutoff',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const client=await t.login('+79996543101','client');
    const other=await t.login('+79996543102','client');
    const order=async(p:string,at:string)=>(await t.db.one<{id:string}>(
      "insert into orders(client_id,created_by,service,payment_method,created_at) values ($1,$1,'diag','invoice',$2) returning id",[p,at]))!.id;
    const a=await order(client.id,'2026-09-10T12:00:00Z');
    const b=await order(other.id,'2026-09-11T00:00:00Z');
    const before=await order(client.id,'2026-09-09T00:00:00Z');
    const payment=async(o:string,provider:string,key:string)=>(await t.db.one<{id:string}>(
      "insert into payments(order_id,kind,method,amount,client_fee,total,status,provider,idempotency_key) values ($1,'work','invoice',10000,500,10500,'captured',$2,$3) returning id",[o,provider,key]))!.id;
    const pay=await payment(a,'fixture-bank','ltv-fixture-a');
    const mock=await payment(a,'mock','ltv-fixture-mock');
    const otherPay=await payment(b,'fixture-bank','ltv-fixture-b');
    const prior=await payment(before,'fixture-bank','ltv-fixture-prior');
    const add=(o:string,p:string|null,amount:number,kind:string,at:string,account='platform')=>t.db.query(
      'insert into ledger_entries(order_id,payment_id,account,amount,kind,created_at) values ($1,$2,$3,$4,$5,$6)',[o,p,account,amount,kind,at]);
    const time='2026-09-10T12:00:00Z', last='2026-11-29T23:59:59Z';
    await add(a,pay,1000,'fee',time);
    await add(a,pay,-250,'refund',last);
    await add(a,mock,999,'fee',last);
    await add(a,null,99,'fee',last);
    await add(a,otherPay,99,'fee',last);
    await add(before,prior,99,'fee',last);
    await add(a,pay,999,'fee','2026-09-10T11:59:59Z');
    await add(a,pay,999,'fee','2026-11-30T00:00:00Z');
    await add(b,otherPay,999,'fee',last);
    await add(a,pay,999,'earning',last,'performer');
    const result=await t.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      return read(q,scope,{...fixture,members:[{...member,payerId:client.id}]});
    });
    assert.deepEqual(result.rows,[{bucket:id,candidateFeeKopecks:'1000',
      candidateRefundKopecks:'-250',candidatePostings:2,unclassifiedPostings:3,
      knownMockPostings:1,bankReceiptConfirmed:false,coverage:'partial'}]);
    assert.equal(JSON.stringify(result).includes(client.id),false);
  }finally{await t.close();}
});
