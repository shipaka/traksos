import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readChatScopedInbox, markChatScopedNotificationRead, markChatScopedInboxRead } from '../src/services/chatInbox.ts';
import { CHAT_RECIPIENT_SCOPE_SQL, chatPushHint } from '../src/services/chatRecipients.ts';
import type { Queryable } from '../src/db/index.ts';

const orderId='d39d2600-f992-4d2d-99d8-04df29affc0a';
const userId='owner';
const row={id:1,kind:'chat_push',title:'Private order',body:'Private message',data:{orderId,phone:'private'},created_at:'2026-12-01',read_at:null,unread_total:1};
const absent=(e:any)=>e.status===404 && e.code==='not_found';

function assertScope(sql:string){
  assert.ok(sql.includes('n.user_id=$1'));
  assert.ok(sql.includes("not in ('chat','chat_push')"));
  assert.ok(sql.includes('u.id=n.user_id'));
  assert.ok(sql.includes(CHAT_RECIPIENT_SCOPE_SQL));
  assert.ok(sql.includes("case when (n.data->>'orderId') ~*"));
  assert.ok(sql.includes("then (n.data->>'orderId')::uuid else null end"));
}

test('inbox filters before counting and limiting, with one query snapshot',async()=>{
  let reads=0;
  const q={query:async(sql:string,params:unknown[])=>{
    reads++;assertScope(sql);assert.deepEqual(params,[userId]);
    assert.ok(sql.includes('count(*) filter(where n.read_at is null) over()'));
    assert.ok(sql.includes('order by n.id desc limit 100'));
    return [row];
  }} as unknown as Queryable;
  const result=await readChatScopedInbox(q,userId);
  assert.equal(reads,1);assert.equal(result.unread,1);
  assert.equal(result.items.length,1);
  const hint=chatPushHint(orderId);
  assert.deepEqual(result.items[0],{id:1,kind:'chat_push',title:hint.title,body:hint.body,data:hint.data,created_at:row.created_at,read_at:null});
});

test('legacy chat is minimized while unrelated notifications keep original payload',async()=>{
  const ordinary={...row,id:2,kind:'order',title:'Order status',data:{status:'accepted'}};
  const q={query:async()=>[{...row,kind:'chat',data:{orderId:orderId.toUpperCase(),secret:1}},ordinary]} as unknown as Queryable;
  const result=await readChatScopedInbox(q,userId);
  assert.deepEqual(result.items[0].data,{orderId});
  assert.equal(result.items[0].body,chatPushHint(orderId).body);
  const {unread_total:_,...expected}=ordinary;
  assert.deepEqual(result.items[1],expected);
});

test('no visible notifications yields no unread count; unexpected malformed rows fail closed',async()=>{
  const empty={query:async()=>[]} as unknown as Queryable;
  assert.deepEqual(await readChatScopedInbox(empty,userId),{unread:0,items:[]});
  for(const data of [null,{}, {orderId:'invalid'}, {orderId:12}])
    await assert.rejects(readChatScopedInbox({query:async()=>[{...row,data}]} as unknown as Queryable,userId));
});

test('individual read uses the same visibility predicate for update and retry',async()=>{
  let calls=0;
  const q={one:async(sql:string,params:unknown[])=>{
    calls++;assertScope(sql);assert.deepEqual(params,[userId,1]);
    return calls===1?null:{read_at:'2026-12-01'};
  }} as unknown as Queryable;
  assert.deepEqual(await markChatScopedNotificationRead(q,userId,1),{ok:true,id:1,readAt:'2026-12-01'});
  assert.equal(calls,2);
});

test('foreign, missing or hidden individual notifications have the same denial',async()=>{
  const q={one:async(sql:string)=>{assertScope(sql);return null;}} as unknown as Queryable;
  await assert.rejects(markChatScopedNotificationRead(q,userId,1),absent);
});

test('bulk read does not mark inaccessible chat records',async()=>{
  let calls=0;
  const q={query:async(sql:string,params:unknown[])=>{
    calls++;assertScope(sql);assert.deepEqual(params,[userId]);
    assert.ok(sql.includes('n.read_at is null'));
    return [];
  }} as unknown as Queryable;
  assert.deepEqual(await markChatScopedInboxRead(q,userId),{ok:true});assert.equal(calls,1);
});
