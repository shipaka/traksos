import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {storeAdminAuditInbox as store,type AuditInboxCandidate,type AuditInboxAuthority} from '../src/services/adminAuditInbox.ts';
const ownerId='00000000-0000-4000-8000-000000000001',actorId='00000000-0000-4000-8000-000000000002';
const c:AuditInboxCandidate={ownerId,policyRevision:'test',fromMs:100,toMs:200,signal:{
  actorId,category:'role_change',severity:'warning',eventCount:2,firstAtMs:120,lastAtMs:150,
  dedupKey:JSON.stringify(['admin-audit-v1','test',100,200,actorId,'role_change'])
}};
const verified:AuditInboxAuthority={verifyAndLock:async()=>true};
function fixture(options:{failInbox?:boolean;now?:string;driver?:Db['driver']}={}){
  const receipts=new Map<string,number>(),inbox:unknown[][]=[];
  let receiptWrites=0;
  const q:Queryable={
    async query<T>(sql:string,params?:unknown[]):Promise<T[]>{
      if(sql.includes('insert into notifications')){
        if(options.failInbox)throw new Error('inbox unavailable');
        inbox.push(params!);
      }
      return [];
    },
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      if(sql.includes('clock_timestamp'))return {now_ms:options.now??'200'} as T;
      if(sql.includes('insert into admin_audit_inbox_receipts')){
        receiptWrites++;const key=JSON.stringify(params!.slice(0,2)),level=params![2] as number;
        if((receipts.get(key)??0)>=level)return null;
        receipts.set(key,level);return {level} as T;
      }
      throw new Error('unexpected query');
    }
  };
  const db:Db={...q,driver:options.driver??'pg',async tx(fn){
    const old=new Map(receipts),count=inbox.length;
    try{return await fn(q);}catch(e){receipts.clear();for(const [k,v] of old)receipts.set(k,v);inbox.length=count;throw e;}
  },exec:async()=>{},close:async()=>{}};
  return {db,inbox,receipts,options,receiptWrites:()=>receiptWrites};
}
const critical:AuditInboxCandidate={...c,signal:{...c.signal,severity:'critical',eventCount:3}};
test('one warning and one upward escalation; replay never inserts again',async()=>{
  const f=fixture();
  assert.equal(await store(f.db,c,verified),'stored');
  assert.equal(await store(f.db,c,verified),'unchanged');
  assert.equal(await store(f.db,critical,verified),'stored');
  assert.equal(await store(f.db,c,verified),'unchanged');
  assert.equal(await store(f.db,critical,verified),'unchanged');
  assert.equal(f.inbox.length,2);
  assert.equal(JSON.stringify(f.inbox).includes(actorId),false);
  assert.equal(JSON.stringify(f.inbox).includes(c.signal.dedupKey),false);
});
test('critical first suppresses lower severity and inbox erasure does not reset receipt',async()=>{
  const f=fixture();assert.equal(await store(f.db,critical,verified),'stored');
  f.inbox.length=0;assert.equal(await store(f.db,c,verified),'unchanged');
  assert.equal(await store(f.db,critical,verified),'unchanged');assert.equal(f.inbox.length,0);
});
test('denial or expired authority leaves no receipt or notification',async()=>{
  const f=fixture();assert.equal(await store(f.db,c,{verifyAndLock:async()=>false}),'unavailable');
  assert.equal(f.receiptWrites(),0);assert.equal(f.inbox.length,0);
});
test('inbox failure rolls back receipt so retry can store exactly once',async()=>{
  const f=fixture({failInbox:true});assert.equal(await store(f.db,c,verified),'unavailable');
  assert.equal(f.receipts.size,0);f.options.failInbox=false;
  assert.equal(await store(f.db,c,verified),'stored');assert.equal(f.inbox.length,1);
});
test('reject mismatched signal identity, window, malformed owner and future window',async()=>{
  const f=fixture();
  for(const invalid of [{...c,ownerId:'foreign'},{...c,fromMs:101},{...c,signal:{...c.signal,dedupKey:'forged'}},
    {...c,signal:{...c.signal,lastAtMs:200}}]){
    assert.equal(await store(f.db,invalid,verified),'unavailable');
  }
  assert.equal(f.receiptWrites(),0);
  assert.equal(await store(fixture({now:'199'}).db,c,verified),'unavailable');
  assert.equal(await store(fixture({driver:'mini'}).db,c,verified),'unavailable');
});
test('independent verified recipient gets independent receipt; callback sees exact candidate',async()=>{
  const f=fixture(),second={...c,ownerId:'00000000-0000-4000-8000-000000000003'};
  assert.equal(await store(f.db,c,verified),'stored');
  assert.equal(await store(f.db,second,{verifyAndLock:async(_q,exact)=>{
    assert.deepEqual(exact,second);return true;
  }}),'stored');
  assert.equal(f.receipts.size,2);
});
