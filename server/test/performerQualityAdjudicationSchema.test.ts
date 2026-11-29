import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';

test('quality schema links distinct source records to a cause and keeps ordered decision revisions', {timeout:60000}, async()=>{
  const t = await setup();
  try {
    const client = await t.login('+79996673501');
    const performer = await t.login('+79996673502','master');
    const staff = await t.login('+79990000001');
    const order = ok(await t.api('POST','/api/orders',{service:'consult'},client.token)).order.id;
    await t.db.query("update orders set performer_id=$2,status='completed',completed_at=now() where id=$1",[order,performer.id]);
    const dispute = (await t.db.one<{id:string}>(
      "insert into mod_cases(kind,title,opened_by,target_id,order_id) values ('dispute','fixture',$1,$2,$3) returning id",
      [client.id,performer.id,order]))!.id;
    const warranty = (await t.db.one<{id:string}>(
      "insert into warranty_claims(order_id,case_root_id,client_id,filed_by,performer_id,defect_description,requested_remedy) values ($1,$1,$2,$2,$3,'Fixture defect description','rework') returning id",
      [order,client.id,performer.id]))!.id;
    const cause = async()=> (await t.db.one<{id:string}>(
      "insert into performer_quality_causes(performer_id,root_order_id,occurred_at) values ($1,$2,now()) returning id",
      [performer.id,order]))!.id;
    const a = await cause(), b = await cause();
    await t.db.query('insert into performer_quality_source_links(cause_id,dispute_id) values ($1,$2)',[a,dispute]);
    await t.db.query('insert into performer_quality_source_links(cause_id,warranty_claim_id) values ($1,$2)',[a,warranty]);
    await assert.rejects(t.db.query('insert into performer_quality_source_links(cause_id,dispute_id) values ($1,$2)',[b,dispute]));
    await assert.rejects(t.db.query('insert into performer_quality_source_links(cause_id) values ($1)',[a]));
    const append = (id:string,rev:number,previous:number|null,state:string,severity:string|null,fault:boolean|null)=>
      t.db.query(`insert into performer_quality_revisions(cause_id,revision,previous_revision,state,severity,performer_at_fault,reason,actor_id)
        values ($1,$2,$3,$4,$5,$6,'Synthetic review fixture',$7)`,[id,rev,previous,state,severity,fault,staff.id]);
    await assert.rejects(append(a,1,null,'confirmed','serious',true));
    await append(a,1,null,'pending',null,null);
    await assert.rejects(append(a,2,1,'confirmed',null,null));
    await assert.rejects(append(a,2,1,'confirmed','serious',null));
    await assert.rejects(append(a,3,2,'confirmed','serious',true));
    await append(a,2,1,'confirmed','serious',true);
    await append(a,3,2,'appealed',null,null);
    await append(a,4,3,'reversed',null,null);
    assert.deepEqual((await t.db.query<{state:string}>('select state from performer_quality_revisions where cause_id=$1 order by revision',[a])).map(x=>x.state),
      ['pending','confirmed','appealed','reversed']);
    await t.db.query('delete from mod_cases where id=$1',[dispute]);
    assert.equal((await t.db.query('select id from performer_quality_source_links where cause_id=$1',[a])).length,1);
    assert.equal((await t.db.query('select revision from performer_quality_revisions where cause_id=$1',[a])).length,4);
  } finally { await t.close(); }
});
