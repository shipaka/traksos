import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import {config} from '../src/config.ts';
import type {AuthUser} from '../src/http/router.ts';
import {PlatformStaffTemporaryAccess} from '../src/services/platformStaffTemporaryAccess.ts';
const adminPhone='+79991150001',modPhone='+79991150002',otherPhone='+79991150003';
const actor=(id:string,phone:string,role:string):AuthUser=>({id,phone,name:null,roles:[role],status:'active',owner_id:null});
const cap='external_cost_alert_summary_read',reason='Temporary supervised review';
test('PG staff temporary access is narrow, auditable, revocable and cannot revive',{timeout:60000},async()=>{
  if(config.sandboxInstance)return;
  const t=await setup();
  const oldAdmin=config.adminPhones.slice(),oldMod=config.moderatorPhones.slice();
  try{
    config.adminPhones.splice(0,config.adminPhones.length,adminPhone);
    config.moderatorPhones.splice(0,config.moderatorPhones.length,modPhone,otherPhone);
    const user=async(phone:string,role:string)=>actor((await t.db.one<{id:string}>(
      'insert into users(phone,roles,status) values($1,array[$2]::text[],\'active\') returning id',[phone,role]))!.id,phone,role);
    const a=await user(adminPhone,'admin'),m=await user(modPhone,'moderator'),stranger=await user(otherPhone,'moderator');
    const s=(await t.db.one<{id:string}>(`insert into external_expense_scopes(accounting_key,service_key,currency,enabled)
      values('org','sms','RUB',true) returning id`))!.id;
    const otherScope=(await t.db.one<{id:string}>(`insert into external_expense_scopes(accounting_key,service_key,currency,enabled)
      values('org','bank','RUB',true) returning id`))!.id;
    await t.db.query('insert into external_expense_read_grants(scope_id,user_id,granted_by) values($1,$2,$2)',[s,a.id]);
    await t.db.query('insert into external_expense_alert_grants(scope_id,user_id,granted_by) values($1,$2,$2)',[s,a.id]);
    const seed=async(scopeId:string,ch:string,state:string)=>t.db.query(`insert into external_expense_alert_cases
      (id,scope_id,baseline_start,baseline_end,current_start,current_end,policy,observation,state)
      values($1,$2,'2026-11-01','2026-11-02','2026-11-02','2026-11-03','{}'::jsonb,
      '{"secret":"never return 999999"}'::jsonb,$3)`,['external_cost_'+ch.repeat(64),scopeId,state]);
    await seed(s,'a','open');await seed(s,'b','resolved');await seed(otherScope,'c','open');
    const api=new PlatformStaffTemporaryAccess(t.db);
    const options=await api.issueOptions(a);
    assert.equal(options.status,'available');
    assert.deepEqual(options.scopes.map(x=>x.id),[s]);
    assert.deepEqual(new Set(options.staff.map(x=>x.id)),new Set([m.id,stranger.id]));
    assert.doesNotMatch(JSON.stringify(options),/799911500/);
    await assert.rejects(api.issueOptions(m));
    const issue=()=>api.issue(a,s,m.id,randomUUID(),cap,3600,reason);
    await assert.rejects(api.issue(m,s,m.id,randomUUID(),cap,3600,reason));
    await assert.rejects(api.issue(a,s,a.id,randomUUID(),cap,3600,reason));
    await assert.rejects(api.issue(a,s,m.id,randomUUID(),'payment_execute',3600,reason));
    await assert.rejects(api.issue(a,otherScope,m.id,randomUUID(),cap,3600,reason));
    const key=randomUUID(),g=await api.issue(a,s,m.id,key,cap,3600,reason);
    const replay=await api.issue(a,s,m.id,key,cap,3600,reason);
    assert.equal(replay.id,g.id);assert.deepEqual(replay.expiresAt,g.expiresAt);assert.equal(replay.replayed,true);
    await assert.rejects(api.issue(a,s,m.id,key,cap,7200,reason));await assert.rejects(issue());
    assert.deepEqual(await api.readAlertSummary(m,g.id),{coverage:'authorized_scope_only',counts:{open:'1',acknowledged:'0',resolved:'1'},financialDetailsIncluded:false});
    const mine=await api.listMine(m);
    assert.deepEqual(mine.items.map(x=>x.id),[g.id]);
    assert.deepEqual(Object.keys(mine.items[0]).sort(),['capability','expiresAt','id']);
    assert.equal((await api.listMine(stranger)).items.length,0);
    assert.equal((await api.listIssued(a)).items[0].state,'issued');
    await assert.rejects(api.listIssued(m));
    await assert.rejects(api.readAlertSummary(stranger,g.id));
    await assert.rejects(t.db.query("update platform_staff_temporary_grants set expires_at=expires_at+interval '1 second' where id=$1",[g.id]));
    await assert.rejects(t.db.query('delete from platform_staff_temporary_grants where id=$1',[g.id]));
    await api.revoke(a,g.id,'Review has been completed');
    await assert.rejects(api.readAlertSummary(m,g.id));
    assert.equal((await api.issue(a,s,m.id,key,cap,3600,reason)).replayed,true);
    assert.equal((await api.listMine(m)).items.length,0);
    assert.equal((await api.listIssued(a)).items[0].state,'ended');
    const g2=await issue();
    await t.db.query("update users set status='blocked' where id=$1",[m.id]);
    await t.db.query("update users set status='active' where id=$1",[m.id]);
    await assert.rejects(api.readAlertSummary(m,g2.id));
    const g3=await issue();
    await t.db.query('update external_expense_scopes set enabled=false where id=$1',[s]);
    await t.db.query('update external_expense_scopes set enabled=true where id=$1',[s]);
    await assert.rejects(api.readAlertSummary(m,g3.id));
    const g4=await issue();
    await t.db.query('update external_expense_read_grants set revoked_at=now() where scope_id=$1 and user_id=$2',[s,a.id]);
    await t.db.query('update external_expense_read_grants set revoked_at=null where scope_id=$1 and user_id=$2',[s,a.id]);
    await assert.rejects(api.readAlertSummary(m,g4.id));
    const expired=(await t.db.one<{id:string}>(`insert into platform_staff_temporary_grants(scope_id,subject_id,issuer_id,request_key,capability,
      duration_seconds,reason,issued_at,expires_at) values($1,$2,$3,$4,$5,60,$6,now()-interval '2 minutes',now()-interval '1 minute') returning id`,
      [s,m.id,a.id,randomUUID(),cap,reason]))!.id;
    await assert.rejects(api.readAlertSummary(m,expired));
    assert.equal((await api.listMine(m)).items.length,0);
    const first=await api.listIssued(a,1);
    assert.equal(first.items.length,1);assert.ok(first.nextCursor);
    assert.notEqual((await api.listIssued(a,1,first.nextCursor!)).items[0].id,first.items[0].id);
    const logs=await t.db.query<{action:string}>("select action from audit_log where target=$1 and action like 'platform.staff_temporary_%'",[g.id]);
    assert.deepEqual(new Set(logs.map(x=>x.action)),new Set(['platform.staff_temporary_issued','platform.staff_temporary_used','platform.staff_temporary_revoked']));
  }finally{
    config.adminPhones.splice(0,config.adminPhones.length,...oldAdmin);
    config.moderatorPhones.splice(0,config.moderatorPhones.length,...oldMod);
    await t.close();
  }
});
