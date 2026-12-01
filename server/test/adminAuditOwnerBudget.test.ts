import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {OwnerScope} from '../src/http/adminAuditSignalRoutes.ts';
import {createAdminAuditOwnerBudget,type AdminAuditOwnerBudgetPolicy} from '../src/services/adminAuditOwnerBudget.ts';
const scope:OwnerScope={ownerId:'00000000-0000-4000-8000-000000000001',sessionHash:'synthetic',authorityEpoch:'e1',policyRevision:'p1',fromMs:100,toMs:200};
const other={...scope,ownerId:'00000000-0000-4000-8000-000000000002'};
const policy:AdminAuditOwnerBudgetPolicy={grant:{owner:2,global:3},read:{owner:1,global:2}};
function fixture(){
  let bucket='10',broken=false,committed=new Map<string,{bucket:number;used:number}>(),transactions=0;
  const calls:Array<{sql:string;params?:unknown[]}>=[];
  const base:Queryable={async query<T>():Promise<T[]>{throw Error('outside transaction');},async one<T>():Promise<T|null>{throw Error('outside transaction');}};
  const db:Db={...base,driver:'pg',exec:async()=>{},close:async()=>{},tx:async fn=>{
    transactions++;const staged=new Map([...committed].map(([k,v])=>[k,{...v}]));
    const q:Queryable={
      async query<T>(sql:string,params?:unknown[]):Promise<T[]>{calls.push({sql,params});return [];},
      async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
        calls.push({sql,params});if(broken)throw Error('private database error');
        if(sql.includes('clock_timestamp'))return {bucket} as T;
        assert.ok(sql.includes('on conflict(operation,identity)'));
        const [op,identity,b,cap]=params!;const k=String(op)+':'+String(identity),n=Number(b),prev=staged.get(k);
        if(prev&&(prev.bucket>n||(prev.bucket===n&&prev.used>=Number(cap))))return null;
        const used=prev?.bucket===n?prev.used+1:1;staged.set(k,{bucket:n,used});return {used} as T;
      }
    };
    const result=await fn(q);committed=staged;return result;
  }};
  return {db,calls,budget:createAdminAuditOwnerBudget(db,policy),setBucket:(b:string)=>{bucket=b;},
    breakDb:()=>{broken=true;},count:()=>transactions,used:(k:string)=>committed.get(k)?.used};
}
test('per-owner and global caps are reserved atomically and grant/read separate',async()=>{
  const f=fixture(),b=f.budget;
  assert.equal(await b.consumeGrantBudget(scope),true);assert.equal(await b.consumeGrantBudget(scope),true);
  assert.equal(await b.consumeGrantBudget(scope),false);assert.equal(f.used('grant:global'),2);
  assert.equal(await b.consumeGrantBudget(other),true);assert.equal(await b.consumeGrantBudget(other),false);
  assert.equal(f.used('grant:global'),3);assert.equal(f.used('grant:owner:'+other.ownerId),1);
  assert.equal(await b.consumeReadBudget(scope),true);assert.equal(await b.consumeReadBudget(scope),false);
  assert.equal(await b.consumeReadBudget(other),true);assert.equal(f.used('read:global'),2);
});
test('session, epoch and report changes do not reset owner budget',async()=>{
  const f=fixture();assert.equal(await f.budget.consumeReadBudget(scope),true);
  assert.equal(await f.budget.consumeReadBudget({...scope,sessionHash:'new',authorityEpoch:'e2',policyRevision:'p2',fromMs:200,toMs:300}),false);
  assert.equal(f.used('read:global'),1);
  assert.equal(JSON.stringify(f.calls).includes('synthetic'),false);
});
test('new bucket resets counts; backward DB time cannot reopen older bucket',async()=>{
  const f=fixture();assert.equal(await f.budget.consumeReadBudget(scope),true);
  f.setBucket('11');assert.equal(await f.budget.consumeReadBudget(scope),true);
  f.setBucket('10');assert.equal(await f.budget.consumeReadBudget(other),false);
  f.setBucket('11');assert.equal(await f.budget.consumeReadBudget(other),true);
});
test('invalid policy, mini database and bad owner never open transaction',async()=>{
  const f=fixture();
  for(const p of [null,{...policy,grant:{owner:0,global:3}},{...policy,read:{owner:3,global:2}},{...policy,read:{owner:1,global:121}}])
    assert.equal(await createAdminAuditOwnerBudget(f.db,p).consumeGrantBudget(scope),false);
  assert.equal(await createAdminAuditOwnerBudget({...f.db,driver:'mini'},policy).consumeReadBudget(scope),false);
  assert.equal(await f.budget.consumeReadBudget({...scope,ownerId:'bad'}),false);assert.equal(f.count(),0);
});
test('clock failures and malformed buckets fail closed',async()=>{
  const f=fixture();for(const n of ['-1','1.5','01','144000000001','not-time']){
    f.setBucket(n);assert.equal(await f.budget.consumeGrantBudget(scope),false);
  }
  f.setBucket('10');f.breakDb();assert.equal(await f.budget.consumeGrantBudget(scope),false);
  assert.equal(f.used('grant:global'),undefined);
});
test('database clock follows transaction lock, global reservation precedes owner',async()=>{
  const f=fixture();assert.equal(await f.budget.consumeGrantBudget(scope),true);
  const c=f.calls;assert.ok(c[2].sql.includes('pg_advisory_xact_lock'));
  assert.ok(c[3].sql.includes('clock_timestamp'));assert.equal(c[4].params?.[1],'global');
  assert.equal(c[5].params?.[1],'owner:'+scope.ownerId);
});
test('constructor snapshots limits, external policy mutation cannot raise cap',async()=>{
  const f=fixture(),p={grant:{owner:1,global:2},read:{owner:1,global:2}},b=createAdminAuditOwnerBudget(f.db,p);
  p.grant.owner=120;p.grant.global=120;
  assert.equal(await b.consumeGrantBudget(scope),true);assert.equal(await b.consumeGrantBudget(scope),false);
});
