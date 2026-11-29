import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';
import type { AuthUser } from '../src/http/router.ts';
import { PerformerQualityReview } from '../src/services/performerQualityReview.ts';

test('quality review checks live staff, source status, stale revision and independent appeal', {timeout:60000},async()=>{
  const t=await setup();
  try {
    const client=await t.login('+79996673601'), performer=await t.login('+79996673602','master');
    const admin=await t.login('+79990000001'), reviewer=await t.login('+79996673603');
    await t.db.query("update users set roles='{moderator}'::text[] where id=$1",[reviewer.id]);
    const actor=(id:string,roles:string[]):AuthUser=>({id,roles,status:'active',phone:'',name:null,owner_id:null});
    const a=actor(admin.id,['admin']), b=actor(reviewer.id,['moderator']);
    const id=ok(await t.api('POST','/api/orders',{service:'consult'},client.token)).order.id;
    await t.db.query("update orders set performer_id=$2,status='completed',completed_at=now() where id=$1",[id,performer.id]);
    const source=(await t.db.one<{id:string}>(
      "insert into mod_cases(kind,title,opened_by,target_id,order_id,status) values ('dispute','fixture',$1,$2,$3,'open') returning id",
      [client.id,performer.id,id]))!.id;
    const cause=(await t.db.one<{id:string}>(
      'insert into performer_quality_causes(performer_id,root_order_id,occurred_at) values ($1,$2,now()) returning id',[performer.id,id]))!.id;
    await t.db.query('insert into performer_quality_source_links(cause_id,dispute_id) values ($1,$2)',[cause,source]);
    await t.db.query("insert into performer_quality_revisions(cause_id,revision,state,reason,actor_id) values ($1,1,'pending','Fixture for review',$2)",[cause,admin.id]);
    const service=new PerformerQualityReview(t.db);
    const confirm={expectedRevision:1,state:'confirmed' as const,severity:'serious' as const,performerAtFault:true,reason:'Verified fixture facts'};
    await assert.rejects(service.append(actor(client.id,['admin']),cause,confirm),{status:403});
    await assert.rejects(service.append(a,cause,confirm),{code:'quality_evidence_unresolved'});
    await t.db.query("update mod_cases set status='resolved',decision='client',decided_at=now(),decided_by=$2 where id=$1",[source,admin.id]);
    const results=await Promise.allSettled([service.append(a,cause,confirm),service.append(a,cause,confirm)]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(results.filter(r=>r.status==='rejected'&&r.reason.code==='quality_stale_revision').length,1);
    assert.equal(await service.confirmationFreshness(cause),'current');
    await t.db.query("update mod_cases set decision_note='Updated evidence' where id=$1",[source]);
    assert.equal(await service.confirmationFreshness(cause),'stale');
    await service.append(a,cause,{expectedRevision:2,state:'appealed',reason:'Appeal received for review'});
    assert.equal(await service.confirmationFreshness(cause),'not_confirmed');
    await assert.rejects(service.append(a,cause,{expectedRevision:3,state:'reversed',reason:'Independent review required'}),{status:403});
    await t.db.query("update mod_cases set status='open',decision=null,decided_at=null where id=$1",[source]);
    await assert.rejects(service.append(b,cause,{...confirm,expectedRevision:3}),{code:'quality_evidence_unresolved'});
    await t.db.query("update users set roles='{client}'::text[] where id=$1",[reviewer.id]);
    await assert.rejects(service.append(b,cause,{expectedRevision:3,state:'reversed',reason:'Reversal after review'}),{status:403});
    await t.db.query("update users set roles='{moderator}'::text[] where id=$1",[reviewer.id]);
    assert.equal((await service.append(b,cause,{expectedRevision:3,state:'reversed',reason:'Reversal after review'})).revision,4);
    await assert.rejects(service.append(b,cause,{...confirm,expectedRevision:4}),{code:'quality_invalid_transition'});
    const notices=await t.db.query<{data:{revision:number;state:string}}>("select data from notifications where kind='performer_quality' and user_id=$1 order by id",[performer.id]);
    assert.deepEqual(notices.map(n=>[n.data.revision,n.data.state]),[[2,'confirmed'],[3,'appealed'],[4,'reversed']]);
    assert.deepEqual((await t.db.query<{state:string}>('select state from performer_quality_revisions where cause_id=$1 order by revision',[cause])).map(r=>r.state),['pending','confirmed','appealed','reversed']);
  } finally {await t.close();}
});
