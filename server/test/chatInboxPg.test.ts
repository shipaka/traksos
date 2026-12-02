import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readChatScopedInbox, markChatScopedNotificationRead, markChatScopedInboxRead } from '../src/services/chatInbox.ts';
import { chatPushHint } from '../src/services/chatRecipients.ts';

// Explicit isolated PG only. helpers.setup() resets public; never enable
// alongside another schema-reset suite on the same database.
const enabled=process.env.TRAKSOS_CHAT_INBOX_PG_TEST==='1';
function requireDisposableDatabase(){
  const raw=process.env.TEST_DATABASE_URL;
  assert.ok(raw,'Explicit disposable TEST_DATABASE_URL required');
  const url=new URL(raw);
  assert.ok(['postgres:','postgresql:'].includes(url.protocol));
  assert.equal(url.pathname,'/traksos_test');
  assert.ok(['127.0.0.1','localhost','[::1]','postgres'].includes(url.hostname));
  assert.equal(url.search,'');
  assert.notEqual(process.env.NODE_ENV,'production');
  assert.notEqual(process.env.TRAKSOS_CHAT_PG_TEST,'1','Run schema-reset suites separately');
}
const hidden=(e:any)=>e.status===404 && e.code==='not_found';

test('real PostgreSQL chat inbox: live scope, counts and read operations',
  {skip:!enabled,timeout:120_000},async ctx=>{
  requireDisposableDatabase();
  const {setup,ok}=await import('./helpers.ts');
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg','No miniPg fallback');
    const owner=await t.login('+79996662201');
    const other=await t.login('+79996662202');
    const worker=await t.login('+79996662203','master');
    async function order(token:string){
      return ok(await t.api('POST','/api/orders',{
        service:'electric',zoneId:'spb',description:'synthetic inbox regression'
      },token)).order.id as string;
    }
    const own=await order(owner.token),foreign=await order(other.token);
    await t.db.query("update orders set status='working',performer_id=$2 where id=$1",[own,worker.id]);
    // Clear only synthetic fixture inboxes before independent assertions.
    await t.db.query('delete from notifications where user_id in ($1,$2,$3)',[owner.id,other.id,worker.id]);
    async function insert(user:string,kind:string,data:unknown){
      const row=await t.db.one<{id:number}>(`
        insert into notifications(user_id,kind,title,body,data)
        values($1,$2,'synthetic private title','synthetic private body',$3::jsonb)
        returning id::int as id`,[user,kind,JSON.stringify(data)]);
      assert.ok(row);
      return row.id;
    }
    async function readAt(id:number){
      return (await t.db.one<{read_at:unknown}>('select read_at from notifications where id=$1',[id]))?.read_at;
    }
    const ownChat=await insert(owner.id,'chat',{orderId:own.toUpperCase(),secret:'synthetic'});
    const ordinary=await insert(owner.id,'order',{status:'accepted'});
    const foreignChat=await insert(owner.id,'chat_push',{orderId:foreign});
    const malformed=await insert(owner.id,'chat',{orderId:'invalid UUID'});
    const missing=await insert(owner.id,'chat',{secret:'synthetic'});
    const otherAccount=await insert(other.id,'chat',{orderId:foreign});
    const workerChat=await insert(worker.id,'chat_push',{orderId:own});
    await ctx.test('visibility filters and minimizes chat before unread count and page',async()=>{
      await t.db.query(`
        insert into notifications(user_id,kind,title,body,data)
        select $1,'chat','hidden','hidden',jsonb_build_object('orderId',$2::text)
        from generate_series(1,105)`,[owner.id,foreign]);
      const inbox=await readChatScopedInbox(t.db,owner.id);
      assert.equal(inbox.unread,2);
      assert.deepEqual(inbox.items.map(x=>x.id),[ordinary,ownChat]);
      const chat=inbox.items.find(x=>x.id===ownChat)!;
      const hint=chatPushHint(own);
      assert.equal(chat.title,hint.title);
      assert.equal(chat.body,hint.body);
      assert.deepEqual(chat.data,{orderId:own});
      assert.deepEqual(inbox.items.find(x=>x.id===ordinary)?.data,{status:'accepted'});
    });
    await ctx.test('individual marking denies malformed and foreign records, including another account',async()=>{
      for(const id of [foreignChat,malformed,missing,otherAccount]){
        await assert.rejects(markChatScopedNotificationRead(t.db,owner.id,id),hidden);
        assert.equal(await readAt(id),null);
      }
      const result=await markChatScopedNotificationRead(t.db,owner.id,ownChat);
      assert.ok(result.readAt);
      assert.deepEqual(await markChatScopedNotificationRead(t.db,owner.id,ownChat),result);
      assert.equal((await readChatScopedInbox(t.db,owner.id)).unread,1);
    });
    await ctx.test('bulk read leaves inaccessible history and other accounts untouched',async()=>{
      await markChatScopedInboxRead(t.db,owner.id);
      assert.equal((await readChatScopedInbox(t.db,owner.id)).unread,0);
      assert.ok(await readAt(ordinary));
      for(const id of [foreignChat,malformed,missing,otherAccount,workerChat])assert.equal(await readAt(id),null);
      const remaining=await t.db.one<{n:number}>(`
        select count(*)::int as n from notifications
        where user_id=$1 and kind='chat' and data->>'orderId'=$2 and read_at is null`,[owner.id,foreign]);
      assert.equal(remaining?.n,105);
    });
    await ctx.test('performer reassignment revokes historical inbox visibility and mutation',async()=>{
      assert.ok((await readChatScopedInbox(t.db,worker.id)).items.some(x=>x.id===workerChat));
      await t.db.query('update orders set performer_id=null where id=$1',[own]);
      assert.ok(!(await readChatScopedInbox(t.db,worker.id)).items.some(x=>x.id===workerChat));
      await assert.rejects(markChatScopedNotificationRead(t.db,worker.id,workerChat),hidden);
      await markChatScopedInboxRead(t.db,worker.id);
      assert.equal(await readAt(workerChat),null);
      assert.ok((await readChatScopedInbox(t.db,owner.id)).items.some(x=>x.id===ownChat));
    });
  }finally{await t.close();}
});
