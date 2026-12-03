import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {writeExpenseAllocation,readExpenseAllocationHistory,type AllocationCommand} from '../src/services/performerExpenseAllocationStore.ts';

const first='00000000-0000-4000-8000-000000000001';
const second='00000000-0000-4000-8000-000000000002';
const expense='00000000-0000-4000-8000-000000000003';
const actor='00000000-0000-4000-8000-000000000004';
const req='00000000-0000-4000-8000-000000000005';
const req2='00000000-0000-4000-8000-000000000006';
const save={action:'save',requestId:req,expenseId:expense,expectedRevision:0,expectedAmountMinor:101,
  expectedSpentOn:'2026-11-20',purpose:'tool',expectedReimbursementMinor:20,
  targets:[{orderId:first,weight:1},{orderId:second,weight:1}]} as const;
const command=():AllocationCommand=>({...save,targets:save.targets.map(t=>({...t}))});
type Stored={expenseId:string;revision:number;action:string;purpose:unknown;sourceAmountMinor:number;
  sourceSpentOn:string;expectedReimbursementMinor:unknown;allocations:unknown[];requestId:string};
function fixture(){
  const versions:Stored[]=[];
  let active=true,assigned=[first,second],actorActive=true,writes=0;
  const q:Queryable={
    async query<T>(sql:string,params?:unknown[]){
      assert.match(sql,/order by id for share/);assert.equal(params?.[0],actor);
      return assigned.map(id=>({id})) as unknown as T[];
    },
    async one<T>(sql:string,params?:unknown[]){
      assert.equal(params?.[0],actor);
      let result:unknown=null;
      if(sql.includes('from users')){assert.match(sql,/for update/);result=actorActive?{id:actor}:null;}
      else if(sql.includes('from performer_expenses')){
        assert.match(sql,/voided_at is null and order_id is null for update/);
        result=active&&params?.[1]===expense?{amountMinor:101,spentOn:'2026-11-20'}:null;
      }else if(sql.includes('where performer_id=$1 and request_id=$2')){
        result=versions.find(v=>v.requestId===params?.[1])??null;
      }else if(sql.includes('order by revision desc limit 1')){
        result=versions[versions.length-1]??null;
      }else if(sql.includes('insert into performer_expense_allocation_versions')){
        assert.ok(params);writes++;
        const v={expenseId:String(params[1]),revision:Number(params[2]),requestId:String(params[3]),action:String(params[4]),
          purpose:params[5],sourceAmountMinor:Number(params[6]),sourceSpentOn:String(params[7]),
          expectedReimbursementMinor:params[8],allocations:JSON.parse(String(params[9])) as unknown[]};
        versions.push(v);result=v;
      }else throw Error('unexpected query');
      return result as T|null;
    }
  };
  const db:Db={...q,driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){return fn(q);},
    async exec(){throw Error('unexpected exec');},async close(){}};
  return {db,versions,writes:()=>writes,deactivate:()=>{active=false;},
    revoke:()=>{actorActive=false;},reassign:()=>{assigned=[first];}};
}
test('candidate allocation writes one version and exact request replay is not a second write',async()=>{
  const f=fixture(),c=command();
  const a=await writeExpenseAllocation(f.db,actor,c);
  assert.equal(a.revision,1);assert.equal(a.changesExpenseTotal,false);assert.equal(a.reimbursementConfirmed,false);
  assert.deepEqual(await writeExpenseAllocation(f.db,actor,c),a);assert.equal(f.writes(),1);
  assert.deepEqual(f.versions[0]?.allocations,[{orderId:first,weight:1,amountMinor:51},{orderId:second,weight:1,amountMinor:50}]);
  await assert.rejects(()=>writeExpenseAllocation(f.db,actor,{...c,expectedReimbursementMinor:21} as AllocationCommand));
  assert.equal(f.writes(),1);
});
test('stale revision rejects a new request and cancellation appends a historical revision',async()=>{
  const f=fixture(),c=command();await writeExpenseAllocation(f.db,actor,c);
  await assert.rejects(()=>writeExpenseAllocation(f.db,actor,{...c,requestId:req2}));
  const cancel={action:'cancel',expenseId:expense,requestId:req2,expectedRevision:1} as const;
  const receipt=await writeExpenseAllocation(f.db,actor,cancel);
  assert.equal(receipt.revision,2);assert.equal(receipt.action,'cancel');
  assert.deepEqual(await writeExpenseAllocation(f.db,actor,cancel),receipt);
  assert.equal(f.versions[0]?.action,'save');assert.equal(f.versions[1]?.action,'cancel');
  assert.equal(f.writes(),2);
});
test('new attribution rejects reassignment and inactive source or actor',async()=>{
  const f=fixture();f.reassign();
  await assert.rejects(()=>writeExpenseAllocation(f.db,actor,command()));assert.equal(f.writes(),0);
  f.deactivate();await assert.rejects(()=>writeExpenseAllocation(f.db,actor,command()));
  const other=fixture();other.revoke();await assert.rejects(()=>writeExpenseAllocation(other.db,actor,command()));
});
test('history projection masks unavailable identifiers and source cancellation makes history ineffective',async()=>{
  const historical={expenseId:expense,revision:1,action:'save',purpose:'tool',sourceAmountMinor:101,
    sourceSpentOn:'2026-11-20',expectedReimbursementMinor:20,
    allocations:[{orderId:null,available:false,weight:1,amountMinor:51},{orderId:second,available:true,weight:1,amountMinor:50}]};
  const db:Queryable={async query(){throw Error('unexpected');},async one<T>(sql:string,params?:unknown[]){
    assert.match(sql,/e\.performer_id=a\.id/);assert.match(sql,/o\.performer_id=p\.performer_id/);
    assert.deepEqual(params,[actor,expense,null,21]);
    return {sourceActive:false,currentRevision:1,currentAction:'save',items:[historical]} as unknown as T;
  }};
  const result=await readExpenseAllocationHistory(db,actor,expense);
  assert.equal(result.effective,false);assert.deepEqual(result.items,[historical]);
  assert.equal(result.nextBeforeRevision,null);
});
