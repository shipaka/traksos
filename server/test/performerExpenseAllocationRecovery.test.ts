import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {recoverExpenseAllocation,writeExpenseAllocation,type AllocationCommand} from '../src/services/performerExpenseAllocationStore.ts';
import {decodeAllocationRecovery,allocationRecoveryTerminal,allocationRecoveryNotice,retainAllocation,beginAllocation,endAllocation,pendingAllocation,clearForeignAllocation} from '../../web/src/screens/performerExpenseAllocationCommand.ts';

const actor='00000000-0000-4000-8000-000000000001';
const expense='00000000-0000-4000-8000-000000000002';
const req='00000000-0000-4000-8000-000000000003';
const first='00000000-0000-4000-8000-000000000004';
const second='00000000-0000-4000-8000-000000000005';
const cmd={action:'save',requestId:req,expenseId:expense,expectedRevision:0,expectedAmountMinor:101,
  expectedSpentOn:'2026-11-20',purpose:'tool',expectedReimbursementMinor:20,targets:[{orderId:first,weight:1},{orderId:second,weight:1}]} as const;
const command=():AllocationCommand=>({...cmd,targets:cmd.targets.map(t=>({...t}))});
const stored={expenseId:expense,revision:1,action:'save',purpose:'tool',sourceAmountMinor:101,sourceSpentOn:'2026-11-20',
  expectedReimbursementMinor:20,allocations:[{orderId:first,weight:1,amountMinor:51},{orderId:second,weight:1,amountMinor:50}]};
function fixture(options:{stored?:unknown;source?:{voided:boolean;revision:number}|null;actor?:boolean}={}){
  const calls:string[]=[];
  const q:Queryable={
    async query(){throw Error('Recovery must not write or load target details');},
    async one<T>(sql:string,params?:unknown[]){
      calls.push(sql);assert.equal(params?.[0],actor);
      if(sql.includes('from users')){assert.match(sql,/for update/);return (options.actor===false?null:{id:actor}) as T|null;}
      if(sql.includes('request_id=$2')){assert.equal(params?.[1],req);return (options.stored??null) as T|null;}
      if(sql.includes('from performer_expenses e')){
        assert.equal(params?.[1],expense);assert.match(sql,/e.performer_id=\$1 and e.id=\$2/);
        return (options.source??null) as T|null;
      }
      throw Error('Unexpected query');
    }
  };
  const db:Db={...q,driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){return fn(q);},
    async exec(){throw Error('Unexpected exec');},async close(){}};
  return {db,calls};
}
test('exact receipt remains recoverable even after original source is voided',async()=>{
  const f=fixture({stored,source:{voided:true,revision:1}});
  const r=await recoverExpenseAllocation(f.db,actor,command());
  assert.equal(r.status,'recorded');assert.equal(r.receipt?.revision,1);
  assert.equal(decodeAllocationRecovery(r,command()),'recorded');
  assert.equal(f.calls.length,2);
  assert.deepEqual(await writeExpenseAllocation(f.db,actor,command()),r.receipt);
  assert.equal(f.calls.length,4);
});
test('same request identifier with different payload discloses no stored expense or receipt',async()=>{
  const f=fixture({stored:{...stored,expenseId:second}});
  const r=await recoverExpenseAllocation(f.db,actor,command());
  assert.equal(r.status,'request_conflict');assert.equal(r.receipt,null);
  assert.equal(r.expenseId,expense);assert.equal(f.calls.length,2);
});
test('terminal outcome requires immutable void or strictly greater revision',async()=>{
  for(const [source,expected] of [
    [{voided:true,revision:0},'source_voided'],
    [{voided:false,revision:1},'superseded'],
    [{voided:false,revision:0},'unknown'],
    [null,'unknown']
  ] as const){
    const f=fixture({source});const r=await recoverExpenseAllocation(f.db,actor,command());
    assert.equal(r.status,expected);assert.equal(r.receipt,null);
    assert.equal(allocationRecoveryTerminal(decodeAllocationRecovery(r,command())),expected!=='unknown');
    assert.equal(f.calls.length,3);
  }
});
test('revoked actor cannot recover an otherwise existing receipt',async()=>{
  const f=fixture({stored,actor:false});
  await assert.rejects(()=>recoverExpenseAllocation(f.db,actor,command()));
  assert.equal(f.calls.length,1);
});
test('unknown or mismatched response retains same pending command, verified terminal releases it',async()=>{
  clearForeignAllocation(null);
  const c=command();assert.equal(retainAllocation('session-z','master-z',c),true);
  const r=await recoverExpenseAllocation(fixture({source:{voided:false,revision:0}}).db,actor,c);
  let entry=beginAllocation('session-z','master-z')!;
  endAllocation(entry,allocationRecoveryTerminal(decodeAllocationRecovery(r,c)));
  assert.deepEqual(pendingAllocation('session-z')?.command,c);
  const terminal=await recoverExpenseAllocation(fixture({source:{voided:false,revision:1}}).db,actor,c);
  assert.equal(decodeAllocationRecovery({...terminal,requestId:second},c),null);
  entry=beginAllocation('session-z','master-z')!;
  endAllocation(entry,allocationRecoveryTerminal(decodeAllocationRecovery(terminal,c)));
  assert.equal(pendingAllocation('session-z'),null);
  assert.match(allocationRecoveryNotice('superseded'),/Обновляем историю/);
});
