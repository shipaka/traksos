import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import type {DisputeSlaPolicy} from '../src/domain/ownerDisputeSla.ts';
import {materializeDisputeSlaNotices,readOwnerDisputeDigest} from '../src/services/ownerDisputeSlaNotice.ts';

const rule={dueAfterMs:1000,remindBeforeMs:200,escalateAfterMs:500,unassignedAfterMs:100};
const sla:DisputeSlaPolicy={version:'synthetic-test',rules:{1:rule,2:rule,3:rule}};
test('concurrent notice materialization is durable, deduplicated and rechecks the source',{timeout:60000},async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const owner=await t.login('+79990000001');
    const policy={recipientId:owner.id,sla};
    const c=(await t.db.one<{id:string}>("insert into mod_cases(kind,title,priority,created_at) values('dispute','private fixture',1,now()-interval '10 minutes') returning id"))!;
    const responses=await Promise.all(Array.from({length:6},()=>materializeDisputeSlaNotices(t.db,policy,c.id)));
    assert.equal(responses.reduce((n,r)=>n+r.created,0),2);
    const notices=await t.db.query<{id:string;body:string;data:unknown}>("select id,body,data from notifications where user_id=$1 and kind='owner_dispute_sla'",[owner.id]);
    assert.equal(notices.length,2);
    assert.equal(JSON.stringify(notices).includes(c.id),false);
    assert.equal(JSON.stringify(notices).includes('private fixture'),false);
    await t.db.query("delete from notifications where user_id=$1 and kind='owner_dispute_sla'",[owner.id]);
    assert.equal((await materializeDisputeSlaNotices(t.db,policy,c.id)).created,0);
    await t.db.query("update mod_cases set status='resolved' where id=$1",[c.id]);
    assert.equal((await materializeDisputeSlaNotices(t.db,policy,c.id)).status,'source_not_open');
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[owner.id]);
    assert.equal((await materializeDisputeSlaNotices(t.db,policy,c.id)).status,'recipient_unavailable');
  }finally{await t.close();}
});
test('digest preserves unavailable policy and summarizes current open cases without personal payload',async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    assert.equal((await readOwnerDisputeDigest(t.db,actor)).counts,null);
    await t.db.query("insert into mod_cases(kind,title,priority,created_at) values('dispute','private fixture',1,now()-interval '10 minutes')");
    const digest=await readOwnerDisputeDigest(t.db,actor,sla);
    assert.deepEqual(digest.counts,{open:1,assigned:0,unassigned:1,reminder:0,overdue:1,escalation:1,unassignedGraceElapsed:1});
    assert.equal(JSON.stringify(digest).includes('private fixture'),false);
    await t.db.query("update users set admin_preview_until=now()+interval '1 hour' where id=$1",[admin.id]);
    await assert.rejects(readOwnerDisputeDigest(t.db,actor,sla),{status:403});
  }finally{await t.close();}
});
