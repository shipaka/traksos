import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import {IncidentOperationJournal} from '../src/services/incidentOperationJournal.ts';
import {IncidentAdminInbox} from '../src/services/incidentAdminInbox.ts';

const at=Date.parse('2026-11-29T12:00:00Z');
async function incident(j:IncidentOperationJournal,financial=false){
  const id=randomUUID();
  await j.start({correlationId:id,eventId:randomUUID(),component:financial?'payments':'worker',
    operationKind:financial?'financial':'other',startedMs:at,deadlineMs:at+1000});
  await j.observe({correlationId:id,eventId:randomUUID(),atMs:at+1,outcome:'unknown'});
  return id;
}
test('grouped incident inbox is durable, admin-only and idempotent', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'),client=await t.login('+79991112233');
    const j=new IncidentOperationJournal(t.db),inbox=new IncidentAdminInbox(t.db);
    const recovered=await incident(j);
    await j.observe({correlationId:recovered,eventId:randomUUID(),atMs:at+2,outcome:'succeeded'});
    await incident(j);await incident(j,true);
    const r=await inbox.tick(20);
    assert.deepEqual(r,{state:'announced',announced:2,notifications:1});
    assert.equal((await inbox.tick(20)).announced,0);
    const notifications=await t.db.query<{user_id:string;data:{count:number;financialCount:number}}>(
      "select user_id,data from notifications where kind='incident_admin'");
    assert.equal(notifications.length,1);
    assert.equal(notifications[0].user_id,admin.id);
    assert.notEqual(notifications[0].user_id,client.id);
    assert.deepEqual(notifications[0].data,{kind:'incident_admin',count:2,financialCount:1});
    assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from incident_admin_inbox_markers'))?.n,2);
  }finally{await t.close();}
});

test('unavailable permanent admins leave incidents unannounced; concurrent ticks do not duplicate', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const j=new IncidentOperationJournal(t.db),inbox=new IncidentAdminInbox(t.db);
    await incident(j);
    await t.db.query("update users set admin_preview_until=now()+interval '1 hour' where id=$1",[admin.id]);
    assert.equal((await inbox.tick(10)).state,'no_admin');
    await t.db.query('update users set admin_preview_until=null where id=$1',[admin.id]);
    const results=await Promise.all(Array.from({length:4},()=>inbox.tick(10)));
    assert.equal(results.reduce((sum,r)=>sum+r.announced,0),1);
    assert.equal((await t.db.one<{n:number}>("select count(*)::int as n from notifications where kind='incident_admin'"))?.n,1);
  }finally{await t.close();}
});

test('failed inbox write rolls back marker and later scan can announce', {timeout:60000},async()=>{
  const t=await setup();
  try{
    await t.login('+79990000001');
    const j=new IncidentOperationJournal(t.db),inbox=new IncidentAdminInbox(t.db);
    await incident(j);
    await t.db.exec(`create function fail_incident_inbox() returns trigger language plpgsql as $$
      begin if new.kind='incident_admin' then raise exception 'fixture fault'; end if; return new; end; $$;
      create trigger fail_incident_inbox before insert on notifications for each row execute function fail_incident_inbox();`);
    await assert.rejects(inbox.tick(10),/fixture fault/);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from incident_admin_inbox_markers'))?.n,0);
    await t.db.exec('drop trigger fail_incident_inbox on notifications; drop function fail_incident_inbox();');
    assert.equal((await inbox.tick(10)).announced,1);
    await assert.rejects(inbox.tick(201),/incident_inbox_invalid_limit/);
  }finally{await t.close();}
});
