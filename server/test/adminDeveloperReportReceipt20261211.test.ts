import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';

test('PG: admin report concurrent retry, actor-scoped receipt and independent intent',{timeout:60000},async()=>{
 const t=await setup();
 try{
  const admin=await t.login('+79990000001'),client=await t.login('+79995550123');
  const endpoint='/api/admin/developer-reports',requestId=randomUUID();
  const report={requestId,category:'other',details:'Изолированный тест повтора обращения'};
  const [a,b]=await Promise.all([t.api('POST',endpoint,report,admin.token),t.api('POST',endpoint,report,admin.token)]);
  assert.equal(a.status,200);assert.equal(b.status,200);assert.equal(a.body.id,b.body.id);
  assert.equal((await t.db.one<{n:number}>('select count(*)::int n from admin_developer_reports where created_by=$1 and details=$2',[admin.id,report.details]))?.n,1);
  assert.equal((await t.api('POST',endpoint,{...report,details:'Иное независимое обращение'},admin.token)).status,409);
  const receiptPath=endpoint+'/receipts/'+requestId;
  assert.equal((await t.api('GET',receiptPath,undefined,admin.token)).body.receipt.id,a.body.id);
  assert.equal((await t.api('GET',receiptPath,undefined,client.token)).status,403);
  const next=await t.api('POST',endpoint,{...report,requestId:randomUUID()},admin.token);
  assert.equal(next.status,200);assert.notEqual(next.body.id,a.body.id);
 }finally{await t.close();}
});
