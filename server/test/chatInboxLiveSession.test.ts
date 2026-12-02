import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import { readLiveChatInbox, markLiveChatNotificationRead, markLiveChatInboxRead } from '../src/services/chatInboxLiveSession.ts';

const actor='owner';
const hash='a'.repeat(64);
const denied=(e:any)=>e.status===401 && e.code==='unauthorized';

function fixture(validity:boolean[]){
  const events:string[]=[];
  let checks=0;
  let committed=false;
  let rolledBack=false;
  const q={
    one:async(sql:string,params:unknown[])=>{
      if(sql.includes('from sessions s')){
        events.push('session');
        assert.deepEqual(params,[hash,actor]);
        assert.ok(sql.includes('clock_timestamp()'));
        assert.ok(sql.includes('for share of s'));
        return validity[checks++]?{ok:1}:null;
      }
      events.push('individual');
      assert.deepEqual(params,[actor,12]);
      return {id:12,read_at:'2026-12-02'};
    },
    query:async(sql:string,params:unknown[])=>{
      assert.deepEqual(params,[actor]);
      if(sql.includes('update notifications'))events.push('bulk');
      else events.push('list');
      return [];
    }
  } as unknown as Queryable;
  const db={
    tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>{
      events.push('begin');
      try{
        const result=await fn(q);
        committed=true;events.push('commit');
        return result;
      }catch(e){rolledBack=true;events.push('rollback');throw e;}
    }
  } as unknown as Db;
  return {db,events,get committed(){return committed;},get rolledBack(){return rolledBack;}};
}

test('invalid bearer digest never starts a transaction',async()=>{
  const f=fixture([true,true]);
  await assert.rejects(readLiveChatInbox(f.db,actor,'not-a-hash'),denied);
  assert.deepEqual(f.events,[]);
});

test('missing session denies inbox before querying notifications',async()=>{
  const f=fixture([false]);
  await assert.rejects(readLiveChatInbox(f.db,actor,hash),denied);
  assert.deepEqual(f.events,['begin','session','rollback']);
});

test('authorized list checks the same session twice in one transaction',async()=>{
  const f=fixture([true,true]);
  assert.deepEqual(await readLiveChatInbox(f.db,actor,hash),{unread:0,items:[]});
  assert.deepEqual(f.events,['begin','session','list','session','commit']);
});

test('expiry after list denies response',async()=>{
  const f=fixture([true,false]);
  await assert.rejects(readLiveChatInbox(f.db,actor,hash),denied);
  assert.deepEqual(f.events,['begin','session','list','session','rollback']);
});

test('authorized individual read keeps existing response contract',async()=>{
  const f=fixture([true,true]);
  assert.deepEqual(await markLiveChatNotificationRead(f.db,actor,hash,12),
    {ok:true,id:12,readAt:'2026-12-02'});
  assert.deepEqual(f.events,['begin','session','individual','session','commit']);
});

test('expiry during individual and bulk mutations propagates transaction failure',async()=>{
  for(const kind of ['individual','bulk'] as const){
    const f=fixture([true,false]);
    const operation=kind==='individual'
      ?markLiveChatNotificationRead(f.db,actor,hash,12)
      :markLiveChatInboxRead(f.db,actor,hash);
    await assert.rejects(operation,denied);
    assert.deepEqual(f.events,['begin','session',kind,'session','rollback']);
    assert.equal(f.committed,false);
    assert.equal(f.rolledBack,true);
  }
});

test('authorized bulk read keeps existing response contract',async()=>{
  const f=fixture([true,true]);
  assert.deepEqual(await markLiveChatInboxRead(f.db,actor,hash),{ok:true});
  assert.deepEqual(f.events,['begin','session','bulk','session','commit']);
});
