import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';
import type { AuthUser } from '../src/http/router.ts';
import { PerformerQualityAppeal } from '../src/services/performerQualityAppeal.ts';

test('performer appeal is owner-only, versioned and concurrent-replay safe', {timeout:60000},async()=>{
  const t=await setup();
  try {
    const client=await t.login('+79996673701'), performer=await t.login('+79996673702','master');
    const other=await t.login('+79996673703','master'), admin=await t.login('+79990000001');
    const actor=(id:string,roles:string[]):AuthUser=>({id,roles,status:'active',phone:'',name:null,owner_id:null});
    const a=actor(performer.id,['master']), b=actor(other.id,['master']);
    const order=ok(await t.api('POST','/api/orders',{service:'consult'},client.token)).order.id;
    await t.db.query("update orders set performer_id=$2,status='completed',completed_at=now() where id=$1",[order,performer.id]);
    const cause=(await t.db.one<{id:string}>(
      'insert into performer_quality_causes(performer_id,root_order_id,occurred_at) values ($1,$2,now()) returning id',[performer.id,order]))!.id;
    await t.db.query("insert into performer_quality_revisions(cause_id,revision,state,reason,actor_id) values ($1,1,'pending','Synthetic review fixture',$2)",[cause,admin.id]);
    await t.db.query("update users set roles='{moderator}'::text[] where id=$1",[other.id]);
    const service=new PerformerQualityAppeal(t.db);
    const input={expectedRevision:2,reason:'Disputed factual finding'};
    await assert.rejects(service.submit(a,cause,{...input,expectedRevision:1}),{code:'quality_appeal_unavailable'});
    await t.db.query("insert into performer_quality_revisions(cause_id,revision,previous_revision,state,severity,performer_at_fault,reason,actor_id) values ($1,2,1,'confirmed','serious',true,'Synthetic review decision',$2)",[cause,admin.id]);
    await t.db.query("update users set roles='{master,moderator}'::text[] where id=$1",[other.id]);
    await assert.rejects(service.submit(b,cause,input),{status:404});
    await assert.rejects(service.submit(actor(client.id,['master']),cause,input),{status:403});
    const results=await Promise.all(Array.from({length:8},()=>service.submit(a,cause,input)));
    assert.ok(results.every(r=>r.revision===3&&r.state==='appealed'));
    assert.equal(results.filter(r=>!r.replayed).length,1);
    const notices=await t.db.query<{user_id:string;data:Record<string,unknown>;body:string}>("select user_id,data,body from notifications where kind='performer_quality'");
    assert.equal(notices.length,2);
    assert.deepEqual(notices.find(n=>n.user_id===performer.id)?.data,{causeId:cause,revision:3,state:'appealed'});
    assert.deepEqual(notices.find(n=>n.user_id===other.id)?.data,{});
    assert.ok(!notices.some(n=>n.body.includes(input.reason)));
    await assert.rejects(service.submit(a,cause,{...input,reason:'A different explanation'}),{code:'quality_stale_revision'});
    await assert.rejects(service.submit(a,cause,{...input,expectedRevision:3}),{code:'quality_appeal_unavailable'});
    const revisions=await t.db.query<{state:string;actor_id:string}>(
      'select state,actor_id from performer_quality_revisions where cause_id=$1 order by revision',[cause]);
    assert.deepEqual(revisions.map(r=>r.state),['pending','confirmed','appealed']);
    assert.equal(revisions[2].actor_id,performer.id);
    await t.db.query("update users set roles='{client}'::text[] where id=$1",[performer.id]);
    await assert.rejects(service.submit(a,cause,input),{status:403});
  } finally {await t.close();}
});
