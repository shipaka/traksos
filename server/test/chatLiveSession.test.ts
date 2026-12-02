import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChatService } from '../src/services/chat.ts';
import { assertChatLiveSession, requireChatSessionHash } from '../src/services/chatLiveSession.ts';
import type { AuthUser } from '../src/http/router.ts';
import type { Db, Queryable } from '../src/db/index.ts';

const digest='a'.repeat(64);
const owner:AuthUser={id:'owner',phone:'+79996662201',name:null,roles:['client'],status:'active',owner_id:null};
const order={client_id:'owner',created_by:'owner',performer_id:'worker',vehicle_id:'vehicle',service:'diag',status:'working',number:1};
const denied=(e:any)=>e.status===401 && e.code==='unauthorized';

test('malformed or missing digests cannot authorize a chat query',()=>{
  for(const hash of ['', 'a'.repeat(63), 'z'.repeat(64), undefined, null])
    assert.throws(()=>requireChatSessionHash(hash as string),denied);
});

test('session lookup uses exact actor and digest, database wall clock and share lock',async()=>{
  let captured:unknown;
  const q={one:async(sql:string,params:unknown[])=>{
    captured=params;
    assert.ok(sql.includes('s.token_hash=$1')&&sql.includes('s.user_id=$2'));
    assert.ok(sql.includes('s.expires_at>clock_timestamp()')&&sql.includes('for share of s'));
    assert.ok(sql.includes('u.deleted_at is null')&&sql.includes('u.admin_preview_until>clock_timestamp()'));
    return {ok:1};
  }} as unknown as Queryable;
  await assertChatLiveSession(q,owner.id,digest);
  assert.deepEqual(captured,[digest,owner.id]);
});

function fixture(sessions:boolean[]){
  let checks=0,reads=0,staged=0,committed=0,notices=0;
  const q={
    async one(sql:string){
      if(sql.includes('from orders where id='))return order;
      if(sql.includes('from users where id='))return owner;
      if(sql.includes('from sessions s'))return sessions[checks++]?{ok:1}:null;
      if(sql.includes('insert into chat_messages')){
        staged++;return {id:1,order_id:'order',sender_id:owner.id,kind:'text',body:'synthetic'};
      }
      return null;
    },
    async query(){reads++;return [];},
  };
  const db={query:async()=>[{id:'owner',audience:'client'},{id:'worker',audience:'performer'}],tx:async(fn:any)=>{
    try{const result=await fn(q);committed+=staged;return result;}
    finally{staged=0;}
  }} as unknown as Db;
  const notifier={live:()=>notices++,notify:async()=>{notices++;}};
  const service=new ChatService(db,{get:async()=>({suspiciousWords:[]})} as any,
    notifier as any,{mustSee:async()=>order,participants:async()=>['owner','worker']} as any);
  return {service,counts:()=>({checks,reads,staged,committed,notices})};
}

test('revoked session denies list before message reads',async()=>{
  const f=fixture([false]);
  await assert.rejects(f.service.list(owner,'order',0,digest),denied);
  assert.deepEqual(f.counts(),{checks:1,reads:0,staged:0,committed:0,notices:0});
});

test('session expires during list: no history returned',async()=>{
  const f=fixture([true,false]);
  await assert.rejects(f.service.list(owner,'order',0,digest),denied);
  assert.equal(f.counts().checks,2);
  assert.equal(f.counts().reads,3);
});

test('revoked session denies send before insertion',async()=>{
  const f=fixture([false]);
  await assert.rejects(f.service.post(owner,'order','synthetic','text',digest),denied);
  assert.deepEqual(f.counts(),{checks:1,reads:0,staged:0,committed:0,notices:0});
});

test('expiry after insertion rejects before mocked commit and notification',async()=>{
  const f=fixture([true,false]);
  await assert.rejects(f.service.post(owner,'order','synthetic','text',digest),denied);
  assert.deepEqual(f.counts(),{checks:2,reads:0,staged:0,committed:0,notices:0});
});

test('valid session completes the existing send and fanout',async()=>{
  const f=fixture([true,true]);
  const result=await f.service.post(owner,'order','synthetic','text',digest);
  assert.equal(result.id,1);
  assert.deepEqual(f.counts(),{checks:2,reads:0,staged:0,committed:1,notices:2});
});
