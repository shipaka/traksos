import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createChatRefresh, isChatInvalidation, readAuthorizedChat } from '../../web/src/chatAuthorizedRead.ts';

const dto=(messages:any[]=[])=>({messages,participants:[],quickReplies:[]});
const row=(id:number)=>({id,body:'synthetic'});
const deferred=<T>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>{resolve=r});return {promise,resolve};};
const tick=()=>new Promise<void>(r=>setTimeout(r,10));

test('legacy and new chat hints match only the active order; reconnect refreshes',()=>{
  assert.equal(isChatInvalidation({type:'chat_hint',orderId:'a'},'a'),true);
  assert.equal(isChatInvalidation({type:'chat',message:{order_id:'a',body:'ignored'}},'a'),true);
  assert.equal(isChatInvalidation({type:'chat_push',orderId:'a'},'a'),true);
  assert.equal(isChatInvalidation({type:'connection_restored'},'a'),true);
  assert.equal(isChatInvalidation({type:'chat_hint',orderId:'b'},'a'),false);
  assert.equal(isChatInvalidation({type:'chat',message:{order_id:'b'}},'a'),false);
  assert.equal(isChatInvalidation(null,'a'),false);
});

test('read uses existing ascending cursor and publishes all authorized pages',async()=>{
  const cursors:number[]=[];
  const result=await readAuthorizedChat(async after=>{
    cursors.push(after);
    return dto(after===0?Array.from({length:500},(_,i)=>row(i+1)):[row(501)]);
  },()=>true);
  assert.deepEqual(cursors,[0,500]);
  assert.equal(result.messages.length,501);
  assert.equal(result.messages.at(-1)?.id,501);
});

test('malformed or non-increasing history fails closed',async()=>{
  for(const value of [null,{messages:[]},dto([row(2),row(1)]),dto([row(1),row(1)]),dto([{id:1,body:3}])])
    await assert.rejects(readAuthorizedChat(async()=>value,()=>true));
});

test('scope change during page read prevents publication',async()=>{
  const pending=deferred<unknown>();
  let current=true;
  const reading=readAuthorizedChat(()=>pending.promise,()=>current);
  current=false;pending.resolve(dto([row(1)]));
  await assert.rejects(reading,/Сессия/);
});

test('history cap fails rather than silently presenting an incomplete archive',async()=>{
  let reads=0;
  await assert.rejects(readAuthorizedChat(async after=>{
    reads++;return dto(Array.from({length:500},(_,i)=>row(after+i+1)));
  },()=>true),/слишком большая/);
  assert.equal(reads,11);
});

test('burst of hints during active read causes one follow-up, not parallel reads',{timeout:3000},async()=>{
  const first=deferred<ReturnType<typeof dto>>();
  let reads=0;
  const published:number[]=[];
  const done=deferred<void>();
  const controller=createChatRefresh({
    current:()=>true,delayMs:0,
    read:()=>++reads===1?first.promise:Promise.resolve(dto([row(2)])),
    publish:value=>{published.push(value.messages[0].id);if(published.length===2)done.resolve();},
    fail:()=>assert.fail('unexpected failure'),
  });
  try{
    controller.request(true);
    for(let i=0;i<100;i++)controller.request();
    assert.equal(reads,1);
    first.resolve(dto([row(1)]));
    await done.promise;await tick();
    assert.deepEqual(published,[1,2]);assert.equal(reads,2);
  }finally{controller.dispose();}
});

test('disposing active refresh prevents late history publication',async()=>{
  const first=deferred<ReturnType<typeof dto>>();
  let published=0,failed=0;
  const controller=createChatRefresh({
    current:()=>true,delayMs:0,read:()=>first.promise,
    publish:()=>published++,fail:()=>failed++,
  });
  controller.request(true);controller.request();controller.dispose();
  first.resolve(dto([row(1)]));await tick();
  assert.equal(published,0);assert.equal(failed,0);
});

test('denied refresh clears via failure callback and does not retry automatically',async()=>{
  let reads=0,failed=0;
  const controller=createChatRefresh({
    current:()=>true,delayMs:0,
    read:async()=>{reads++;throw new Error('forbidden');},
    publish:()=>assert.fail('unexpected publication'),fail:()=>failed++,
  });
  try{controller.request(true);controller.request();await tick();assert.equal(reads,1);assert.equal(failed,1);}
  finally{controller.dispose();}
});
