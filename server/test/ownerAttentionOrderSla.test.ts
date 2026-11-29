import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {readOwnerOperationalSources,readOwnerDisputes} from '../src/services/ownerAttentionDisputes.ts';

test('owner queue retains unresolved historical SLA incidents without changing order or review state',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const customer=await t.login('+79991117771');
    const master=await t.login('+79991117772','master');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const id=(await t.db.one<{id:string}>(
      "insert into orders(client_id,created_by,performer_id,service,zone_id,status,created_at,accepted_at)"+
      " values ($1,$1,$2,'electric','spb','accepted',now()-interval '60 days',now()-interval '60 days') returning id",
      [customer.id,master.id]))!.id;
    const incidents=await t.db.query<{id:string;review_state:string;due_at:Date}>(`
      insert into order_sla_incidents(order_id,stage,stage_started_at,due_at,opened_at,review_state)
      select $1,'accepted',now()-n*interval '1 day',now()-n*interval '1 day'+interval '20 minutes',
        now()-n*interval '1 day'+interval '25 minutes',state
      from (values (59,'open'),(58,'investigating'),(57,'confirmed'),(56,'excused')) v(n,state)
      returning id,review_state,due_at`,[id]);
    const expected=incidents.filter(i=>['open','investigating'].includes(i.review_state));
    const out=await readOwnerOperationalSources(t.db,actor);
    const source=out.sources.find(s=>s.source==='order_sla');
    assert.equal(source?.coverage,'complete');
    assert.deepEqual(source?.observed,{open:2,deferred:0,overdue:2});
    const items=out.items.filter(x=>x.source==='order_sla');
    assert.deepEqual(items.map(x=>x.id),expected.map(x=>x.id));
    assert.deepEqual(items.map(x=>x.dueAt),expected.map(x=>new Date(x.due_at).getTime()));
    assert.equal((await t.db.one<{status:string}>('select status from orders where id=$1',[id]))?.status,'accepted');
    assert.equal((await readOwnerDisputes(t.db,actor)).sources.find(s=>s.source==='order_sla')?.coverage,'unavailable');
    await t.db.query("update order_sla_incidents set review_state='confirmed' where id=$1",[expected[0].id]);
    assert.deepEqual((await readOwnerOperationalSources(t.db,actor)).items.filter(x=>x.source==='order_sla').map(x=>x.id),[expected[1].id]);
  }finally{await t.close();}
});
