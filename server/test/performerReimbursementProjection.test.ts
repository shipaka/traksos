import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {projectPerformerReimbursement} from '../src/services/performerReimbursementProjection.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),expense=id(2),order=id(3),pay=id(4);
const context={category:'materials',amountMinor:1000,spentOn:'2026-11-20',basis:'direct',revision:null,
  estimatedReimbursementMinor:null,unavailableMinor:0,unlinkedMinor:0,partCount:1,validParts:true,
  contexts:[{orderId:order,costMinor:1000,earningMinor:'10000',refundChargesMinor:'0',payoutMinor:'-5000',
    postingEntries:'2',workPaymentLinkedEarningEntries:'1'}]};
function fixture(row:unknown,parts=1){
  const calls:string[]=[];
  const q:Queryable={
    async query<T>(sql:string){calls.push(sql);assert.equal(sql,'set transaction isolation level repeatable read read only');return [] as T[];},
    async one<T>(sql:string){
      calls.push(sql);
      return (sql.includes('select jsonb_array_length(allocations) parts')?{parts}:row) as T;
    }
  };
  const db:Db={driver:'pg',...q,async tx<T>(fn:(q:Queryable)=>Promise<T>){return fn(q);},
    async exec(){throw Error('unexpected write');},async close(){}};
  return {db,q,calls};
}
test('no independent reader means unknown despite earnings and payouts',async()=>{
  const f=fixture(context);
  const result=await projectPerformerReimbursement(f.db,actor,expense);
  assert.equal(result.status,'unknown');assert.equal(result.confirmedClientReimbursementMinor,null);
  assert.equal(f.calls.length,2);
});
test('independent reader sees scoped read-only transaction and no payment identifiers escape',async()=>{
  const f=fixture(context);
  const result=await projectPerformerReimbursement(f.db,actor,expense,async(q,scope)=>{
    assert.equal(q,f.q);assert.equal(f.calls.length,2);
    assert.deepEqual(scope,{performerId:actor,expenseId:expense,revision:null,sourceAmountMinor:1000,targets:[{orderId:order,costMinor:1000}]});
    const money={authorizedMinor:1000,capturedMinor:800,refundedMinor:100};
    return {version:1,coverage:'complete',performerId:actor,expenseId:expense,revision:null,orders:[
      {orderId:order,coverage:'complete',payments:[{paymentId:pay,currency:'RUB',verification:'independently_verified',
        ...money,components:[{componentId:'material',purpose:'expense_reimbursement',...money,
          shares:[{performerId:actor,expenseId:expense,revision:null,...money}]}]}]}]};
  });
  assert.equal(result.confirmedClientReimbursementMinor,700);assert.equal(result.status,'partial');
  assert.equal(result.bankReceiptConfirmed,false);assert.equal(result.includeInLedgerTotals,false);
  assert.equal(JSON.stringify(result).includes(pay),false);assert.equal(JSON.stringify(result).includes(order),false);
});
test('hidden zero-value target prevents complete coverage even with conserved visible sum',async()=>{
  const f=fixture({...context,basis:'allocated',revision:2,partCount:2},2);
  const result=await projectPerformerReimbursement(f.db,actor,expense,async()=>{throw Error('must not read');});
  assert.equal(result.status,'unknown');assert.equal(f.calls.length,3);
});
test('unlinked or inaccessible source never invokes independent reader',async()=>{
  const f=fixture({...context,basis:'unlinked',unlinkedMinor:1000,contexts:[]});
  assert.equal((await projectPerformerReimbursement(f.db,actor,expense,async()=>{throw Error('must not read');})).status,'unknown');
  const absent=fixture(null);
  await assert.rejects(()=>projectPerformerReimbursement(absent.db,actor,expense,async()=>{throw Error('must not read');}));
});
