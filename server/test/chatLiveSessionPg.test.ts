import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable, Row } from '../src/db/index.ts';
import type { T } from './helpers.ts';

// setup() DROPS public. Never use an inherited production DATABASE_URL.
// Even when explicitly enabled, accept only the disposable local/CI database.
const enabled=process.env.TRAKSOS_CHAT_PG_TEST==='1';
function requireDisposableDatabase(){
  const raw=process.env.TEST_DATABASE_URL;
  assert.ok(raw,'Set explicit TEST_DATABASE_URL for a disposable database');
  const url=new URL(raw);
  assert.ok(['postgres:','postgresql:'].includes(url.protocol));
  assert.equal(url.pathname,'/traksos_test','Only disposable traksos_test database');
  assert.ok(['127.0.0.1','localhost','[::1]','postgres'].includes(url.hostname),'Only local/CI PostgreSQL');
  assert.equal(url.search,'','Do not override connection parameters');
  assert.notEqual(process.env.NODE_ENV,'production');
}

const denied=(e:any)=>e.status===401 && e.code==='unauthorized';
const body='synthetic chat session regression';
const deferred=()=>{let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r});return {promise,resolve};};

test('real PostgreSQL chat session boundary', {skip:!enabled,timeout:120_000}, async ctx=>{
  requireDisposableDatabase();
  const {setup,ok}=await import('./helpers.ts');
  const {sha256}=await import('../src/util.ts');
  const {ChatService}=await import('../src/services/chat.ts');
  const {assertChatLiveSession}=await import('../src/services/chatLiveSession.ts');
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg','No miniPg fallback for a locking regression');
    let seq=0;
    const worker=await t.login('+79996662100','master');
    async function fixture(){
      const account=await t.login('+799966621'+String(++seq).padStart(2,'0'));
      const id=ok(await t.api('POST','/api/orders',{
        service:'electric',zoneId:'spb',description:'synthetic session regression',
      },account.token)).order.id as string;
      // A deliberately synthetic accepted/working order; no real dispatch.
      await t.db.query("update orders set status='working',performer_id=$2 where id=$1",[id,worker.id]);
      const user=await t.app.auth.authenticate(account.token);
      assert.ok(user);
      return {account,id,user,hash:sha256(account.token),path:'/api/orders/'+id+'/messages'};
    }
    const count=async(id:string)=>(await t.db.one<{n:number}>(
      'select count(*)::int as n from chat_messages where order_id=$1',[id]))!.n;

    await ctx.test('HTTP chat works for current owner; logout blocks HTTP and stale direct calls',async()=>{
      const f=await fixture();
      const before=await count(f.id);
      const sent=ok(await t.api('POST',f.path,{body},f.account.token));
      const history=ok(await t.api('GET',f.path,undefined,f.account.token));
      assert.ok(history.messages.some((m:any)=>m.id===sent.id && m.body===body));
      assert.equal(await count(f.id),before+1);
      ok(await t.api('POST','/api/auth/logout',{},f.account.token));
      assert.equal((await t.api('GET',f.path,undefined,f.account.token)).status,401);
      assert.equal((await t.api('POST',f.path,{body},f.account.token)).status,401);
      await assert.rejects(t.app.chat.list(f.user,f.id,0,f.hash),denied);
      await assert.rejects(t.app.chat.post(f.user,f.id,body,'text',f.hash),denied);
      assert.equal(await count(f.id),before+1);
    });

    await ctx.test('a different active account session cannot authorize the owner',async()=>{
      const f=await fixture();
      const before=await count(f.id);
      const otherHash=sha256(worker.token);
      await assert.rejects(t.app.chat.list(f.user,f.id,0,otherHash),denied);
      await assert.rejects(t.app.chat.post(f.user,f.id,body,'text',otherHash),denied);
      assert.equal(await count(f.id),before);
      assert.ok(await t.app.auth.authenticate(worker.token));
    });

    await ctx.test('share lock prevents concurrent session deletion until transaction ends',async()=>{
      const f=await fixture();
      const acquired=deferred(),release=deferred();
      // Same production helper and two actual pool connections.
      const holding=t.db.tx(async q=>{
        await q.query("set local statement_timeout = '10s'");
        await assertChatLiveSession(q,f.user.id,f.hash);
        acquired.resolve();
        await release.promise;
      });
      // Avoid unhandled rejection if acquisition fails before signaling.
      void holding.catch(()=>{});
      try{
        await Promise.race([acquired.promise,holding.then(()=>{throw Error('lock released early');})]);
        await assert.rejects(t.db.tx(async q=>{
          await q.query("set local lock_timeout = '250ms'");
          await q.query('delete from sessions where token_hash=$1',[f.hash]);
        }),(e:any)=>e.code==='55P03');
        assert.ok(await t.app.auth.authenticate(f.account.token));
      }finally{release.resolve();await holding;}
      await t.app.auth.logout(f.account.token);
      assert.equal(await t.app.auth.authenticate(f.account.token),null);
      await assert.rejects(t.app.chat.list(f.user,f.id,0,f.hash),denied);
    });

    // Inject only an observed delay after a real SQL operation. All locks,
    // message rows and commits/rollbacks are those of the canonical Db.
    function delayedService(hash:string,phase:'insert'|'read'){
      let paused=false;
      const wrapped:Db={...t.db,tx:fn=>t.db.tx(async q=>{
        async function pause(){
          if(paused)return;
          paused=true;
          await q.query(`select pg_sleep(least(6.0,greatest(0.0,
            extract(epoch from (expires_at-clock_timestamp()))::double precision)+0.05))
            from sessions where token_hash=$1`,[hash]);
        }
        const proxy:Queryable={
          async one<R=Row>(sql:string,params?:unknown[]):Promise<R|null>{
            const result=await q.one<R>(sql,params);
            if(phase==='insert' && sql.includes('insert into chat_messages'))await pause();
            return result;
          },
          async query<R=Row>(sql:string,params?:unknown[]):Promise<R[]>{
            const result=await q.query<R>(sql,params);
            if(phase==='read' && sql.includes('select m.id::int as id'))await pause();
            return result;
          },
        };
        return fn(proxy);
      })};
      return {
        service:new ChatService(wrapped,t.app.settings,t.app.notifier,t.app.orders),
        paused:()=>paused,
      };
    }

    async function shorten(hash:string){
      await t.db.query("update sessions set expires_at=clock_timestamp()+interval '4 seconds' where token_hash=$1",[hash]);
    }
    await ctx.test('wall-clock expiry after actual INSERT rolls the message back',async()=>{
      const f=await fixture();
      const before=await count(f.id);
      const delayed=delayedService(f.hash,'insert');
      await shorten(f.hash);
      await assert.rejects(delayed.service.post(f.user,f.id,body,'text',f.hash),denied);
      assert.equal(delayed.paused(),true,'must have reached actual INSERT before expiry');
      assert.equal(await count(f.id),before,'real PostgreSQL transaction rolled back');
    });

    await ctx.test('wall-clock expiry after actual history SELECT prevents publication',async()=>{
      const f=await fixture();
      ok(await t.api('POST',f.path,{body},f.account.token));
      const delayed=delayedService(f.hash,'read');
      await shorten(f.hash);
      await assert.rejects(delayed.service.list(f.user,f.id,0,f.hash),denied);
      assert.equal(delayed.paused(),true,'must have reached actual history SELECT');
    });
  }finally{await t.close();}
});
