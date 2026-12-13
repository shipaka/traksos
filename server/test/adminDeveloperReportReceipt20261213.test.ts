import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {AuthUser} from '../src/http/router.ts';
import {setup} from './helpers.ts';

test('PG: report receipt survives late reply, matches intent, and creates one report and one audit',{timeout:60000},async()=>{
 const t=await setup();
 try{
  const owner=await t.login('+79990000001'),client=await t.login('+79995550123');
  const endpoint='/api/admin/developer-reports',requestId=randomUUID();
  const report={requestId,category:'other',details:'Синтетическое административное обращение',phone:'+79995550123',userId:client.id};
  const receiptPath=endpoint+'/receipts/'+requestId;
  assert.deepEqual((await t.api('GET',receiptPath,undefined,owner.token)).body,{receipt:null});
  const [a,b]=await Promise.all([t.api('POST',endpoint,report,owner.token),t.api('POST',endpoint,{...report,requestId:requestId.toUpperCase()},owner.token)]);
  assert.equal(a.status,200);assert.equal(b.status,200);assert.deepEqual(a.body,b.body);
  const old=a.body.id;
  assert.equal((await t.db.one<{n:number}>('select count(*)::int n from admin_developer_reports where created_by=$1',[owner.id]))?.n,1);
  assert.equal((await t.db.one<{n:number}>("select count(*)::int n from audit_log where action='developer_report.create' and target=$1",[old]))?.n,1);
  assert.equal((await t.api('POST',endpoint,{...report,details:'Другой текст при прежнем номере'},owner.token)).status,409);
  assert.deepEqual((await t.api('GET',receiptPath,undefined,owner.token)).body,{receipt:{id:old}});
  assert.equal((await t.api('GET',receiptPath,undefined,client.token)).status,403);
  const {AdminAccessService}=await import('../src/services/adminAccess.ts');
  const receiptService=new AdminAccessService(t.db);
  assert.deepEqual(await receiptService.reportReceipt({id:client.id} as AuthUser,requestId),{receipt:null});
  await t.db.query('update users set phone=$1 where id=$2',['+79995550124',client.id]);
  assert.deepEqual((await t.api('POST',endpoint,report,owner.token)).body,a.body,'same stored intent wins before current card validation');
  assert.equal((await t.api('POST',endpoint,{...report,requestId:randomUUID()},owner.token)).status,400,'new operation must pass current validation');
  assert.equal((await t.api('GET',endpoint+'?id='+old,undefined,owner.token)).body[0]?.id,old);
 }finally{await t.close();}
});

test('PG: rejecting the receipt rolls back the report and audit together',{timeout:60000},async()=>{
 const t=await setup();
 try{
  const admin=await t.login('+79990000001');
  await t.db.exec(`create function reject_fixture_receipt() returns trigger language plpgsql as $$
     begin raise exception 'receipt fixture rollback'; end $$;
     create trigger reject_fixture_receipt before insert on admin_developer_report_receipts
     for each row execute function reject_fixture_receipt();`);
  const requestId=randomUUID(), path='/api/admin/developer-reports';
  const failed=await t.api('POST',path,{requestId,category:'other',details:'Тест атомарности квитанции'},admin.token);
  assert.equal(failed.status,500);
  assert.equal((await t.db.one<{n:number}>('select count(*)::int n from admin_developer_reports'))?.n,0);
  assert.equal((await t.db.one<{n:number}>("select count(*)::int n from audit_log where action='developer_report.create'"))?.n,0);
  assert.deepEqual((await t.api('GET',path+'/receipts/'+requestId,undefined,admin.token)).body,{receipt:null});
 }finally{await t.close();}
});
