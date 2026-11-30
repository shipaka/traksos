import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {decodeStaffCapability,decodeStaffQueue} from '../../web/src/screens/ownerStaffQueueView.ts';
const mod='/api/mod/owner-attention/disputes',adminPath='/api/admin/owner-attention/disputes';
test('staff capability and queues are independently disabled by default',async()=>{
  const t=await setup({ownerAttention:{enabled:true}});
  try{
    const a=await t.login('+79990000001');
    assert.deepEqual(ok(await t.api('GET',mod+'/capability',undefined,a.token)),{enabled:false});
    assert.equal((await t.api('GET',mod+'/mine',undefined,a.token)).status,403);
    assert.equal((await t.api('GET',adminPath+'/sla',undefined,a.token)).status,403);
  }finally{await t.close();}
});
test('explicit staff mount preserves permanent role checks, scope and absent SLA policy',async()=>{
  const t=await setup({ownerDisputeStaff:{enabled:true}});
  try{
    if(t.db.driver!=='pg')return;
    const a=await t.login('+79990000001'),m=await t.login('+79991117771'),c=await t.login('+79991117772');
    await t.db.query("update users set roles=array['moderator']::text[] where id=$1",[m.id]);
    assert.deepEqual(ok(await t.api('GET',mod+'/capability',undefined,a.token)),{enabled:true,admin:true,sla:false});
    assert.deepEqual(ok(await t.api('GET',mod+'/capability',undefined,m.token)),{enabled:true,admin:false,sla:false});
    assert.equal((await t.api('GET',mod+'/capability',undefined,c.token)).status,403);
    assert.equal((await t.api('GET',adminPath+'/unassigned',undefined,m.token)).status,403);
    assert.equal((await t.api('GET',mod+'/mine?assigneeId='+a.id,undefined,m.token)).status,400);
    assert.equal(decodeStaffQueue(ok(await t.api('GET',mod+'/mine',undefined,m.token)),'mine').items.length,0);
    assert.equal(ok(await t.api('GET',adminPath+'/sla',undefined,a.token)).coverage,'unavailable');
    await t.db.query("update users set admin_preview_until=now()+interval '1 hour' where id=$1",[a.id]);
    assert.equal((await t.api('GET',mod+'/capability',undefined,a.token)).status,403);
  }finally{await t.close();}
});
test('staff queue decoder rejects wrong scope, duplicate records and malformed IDs',()=>{
  const row={caseId:'11111111-1111-4111-8111-111111111111',number:1,priority:1,createdAt:'2026-11-30T12:00:00Z',generation:'0',assignmentId:'1',assignedAt:'2026-11-30T12:01:00Z'};
  const q={scope:'mine',coverage:'registered_disputes_only',items:[row],truncated:false};
  assert.equal(decodeStaffQueue(q,'mine').items.length,1);
  assert.throws(()=>decodeStaffQueue(q,'admin_queue'));
  assert.throws(()=>decodeStaffQueue({...q,items:[row,row]},'mine'));
  assert.throws(()=>decodeStaffQueue({...q,items:[{...row,caseId:'../wrong'}]},'mine'));
  assert.throws(()=>decodeStaffCapability({enabled:true,admin:false,sla:true}));
});
