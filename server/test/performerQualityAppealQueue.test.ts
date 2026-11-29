import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';
import type { AuthUser } from '../src/http/router.ts';
import { PerformerQualityAppealQueue } from '../src/services/performerQualityAppealQueue.ts';

test('quality appeal queue is staff-only, current, stable and omits private notes', {timeout:60000},async()=>{
  const t=await setup();
  try {
    const admin=await t.login('+79990000001'), reviewer=await t.login('+79996673801');
    const performer=await t.login('+79996673802','master');
    await t.db.query("update users set roles='{moderator}'::text[] where id=$1",[reviewer.id]);
    const actor=(id:string,roles:string[]):AuthUser=>({id,roles,status:'active',phone:'',name:null,owner_id:null});
    const a=actor(admin.id,['admin']), b=actor(reviewer.id,['moderator']);
    const seed=async(at:string,closed=false)=>{
      const id=(await t.db.one<{id:string}>("insert into performer_quality_causes(performer_id,occurred_at) values ($1,now()) returning id",[performer.id]))!.id;
      await t.db.query("insert into performer_quality_revisions(cause_id,revision,state,reason,actor_id) values ($1,1,'pending','Private initial note',$2)",[id,admin.id]);
      await t.db.query("insert into performer_quality_revisions(cause_id,revision,previous_revision,state,severity,performer_at_fault,reason,actor_id) values ($1,2,1,'confirmed','serious',true,'Private finding note',$2)",[id,admin.id]);
      await t.db.query("insert into performer_quality_revisions(cause_id,revision,previous_revision,state,reason,actor_id,recorded_at) values ($1,3,2,'appealed','Private appeal note',$2,$3)",[id,performer.id,at]);
      if(closed)await t.db.query("insert into performer_quality_revisions(cause_id,revision,previous_revision,state,reason,actor_id) values ($1,4,3,'reversed','Private reversal note',$2)",[id,reviewer.id]);
      return id;
    };
    const first=await seed('2026-12-01T09:00:00.000001Z');
    const second=await seed('2026-12-01T09:00:00.000002Z');
    await seed('2026-12-01T08:00:00.000000Z',true);
    const q=new PerformerQualityAppealQueue(t.db);
    await assert.rejects(q.list(actor(performer.id,['admin'])),{status:403});
    await assert.rejects(q.list(b,{limit:201}),{status:400});
    const page=await q.list(b,{limit:1});
    assert.equal(page.items[0].causeId,first);
    assert.equal(page.items[0].appealOrigin,'performer');
    assert.equal(page.items[0].independentReviewerPossible,true);
    assert.equal(page.items[0].previousConfirmation?.revision,2);
    assert.ok(!JSON.stringify(page).includes('Private'));
    assert.equal(page.nextCursor?.recordedAt,'2026-12-01T09:00:00.000001Z');
    const next=await q.list(b,{limit:1,after:page.nextCursor!});
    assert.deepEqual(next.items.map(r=>r.causeId),[second]);
    assert.equal(next.nextCursor,null);
    assert.equal((await q.list(a)).items[0].independentReviewerPossible,false);
    await t.db.query("update users set roles='{client}'::text[] where id=$1",[reviewer.id]);
    await assert.rejects(q.list(b),{status:403});
  } finally {await t.close();}
});
