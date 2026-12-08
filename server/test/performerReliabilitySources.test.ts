import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';
import { readReliabilitySources } from '../src/services/performerReliabilitySources.ts';

test('source inventory isolates performer, suppresses superseded decisions and cannot establish fault', {timeout:60000}, async()=>{
  const t = await setup();
  try {
    const client = await t.login('+79996673401');
    const a = await t.login('+79996673402','master');
    const b = await t.login('+79996673403','master');
    const order = async (performer: string) => {
      const id = ok(await t.api('POST','/api/orders',{service:'consult'},client.token)).order.id;
      await t.db.query("update orders set performer_id=$2,status='completed',completed_at=now() where id=$1",[id,performer]);
      return id as string;
    };
    const oa = await order(a.id), ob = await order(b.id);
    const dispute = async (orderId:string,target:string) => (await t.db.one<{id:string}>(
      `insert into mod_cases(kind,title,text,opened_by,target_id,order_id,status,decision,decision_note,decided_at)
       values ('dispute','fixture','private material',$1,$2,$3,'resolved','client','private note',now()) returning id`,
      [client.id,target,orderId]))!.id;
    const ma = await dispute(oa,a.id);
    await dispute(ob,b.id);
    await dispute(ob,a.id); // mismatched attribution cannot enter A's inventory
    const wa = (await t.db.one<{id:string}>(
      `insert into warranty_claims(order_id,case_root_id,client_id,filed_by,performer_id,
         defect_description,requested_remedy,status,decision,decision_note,decided_at)
       values ($1,$1,$2,$2,$3,'Private fixture defect','rework','appealed','repair_by_original','Private note',now()) returning id`,
       [oa,client.id,a.id]))!.id;
    const first = await readReliabilitySources(t.db,a.id);
    assert.equal(first.completeEvidence,false);
    assert.equal(first.status,'classification_required');
    assert.equal(first.truncated,false);
    assert.equal(first.sources.length,2);
    const m = first.sources.find(s=>s.sourceId===ma)!;
    const w = first.sources.find(s=>s.sourceId===wa)!;
    assert.equal(m.currentDecision,'client');
    assert.equal(w.currentDecision,null);
    assert.equal(w.decidedAt,null);
    assert.equal(w.caseRootId,oa);
    assert.ok(!JSON.stringify(first).toLowerCase().includes('private'));
    const bounded = await readReliabilitySources(t.db,a.id,1);
    assert.equal(bounded.truncated,true);
    assert.equal(bounded.sources.length,1);
    assert.equal((await readReliabilitySources(t.db,b.id)).sources.length,1);
    await t.db.query("update mod_cases set status='open',decision=null,decided_at=null where id=$1",[ma]);
    assert.equal((await readReliabilitySources(t.db,a.id)).sources.find(s=>s.sourceId===ma)?.currentDecision,null);
    await assert.rejects(readReliabilitySources(t.db,'invalid'),RangeError);
    await assert.rejects(readReliabilitySources(t.db,a.id,201),RangeError);
  } finally { await t.close(); }
});
