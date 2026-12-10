import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import type {Queryable} from '../src/db/index.ts';
import {adminIntentHash,readAdminReceipt,writeAdminReceipt,lookupAdminReceipt} from '../src/services/adminOperationReceipt20261210.ts';
function fixture(){
 const rows=new Map<string,{intent_hash:string;response:unknown}>();const calls:string[]=[];
 const q={query:async(sql:string,p:unknown[])=>{calls.push(sql);if(sql.startsWith('insert into admin_operation_receipts'))rows.set(JSON.stringify(p.slice(0,3)),{intent_hash:String(p[3]),response:p[4]});return [];},one:async(sql:string,p:unknown[])=>{calls.push(sql);return rows.get(JSON.stringify(p))??null;}} as unknown as Queryable;
 return {q,rows,calls};
}
test('same actor, operation and intent replays receipt, different intent rejects',async()=>{
 const {q}=fixture(),hash=adminIntentHash(['user',100,'test']);
 assert.equal(await readAdminReceipt(q,'actor','bonus','key',hash),null);
 await writeAdminReceipt(q,'actor','bonus','key',hash,{ok:true,balance:100});
 assert.deepEqual(await readAdminReceipt(q,'actor','bonus','key',hash),{ok:true,balance:100});
 await assert.rejects(readAdminReceipt(q,'actor','bonus','key',adminIntentHash(['user',200,'test'])));
 assert.equal(await readAdminReceipt(q,'other','bonus','key',hash),null);
 assert.equal(await readAdminReceipt(q,'actor','developer_report','key',hash),null);
 assert.deepEqual(await lookupAdminReceipt(q,'actor','bonus','key'),{receipt:{ok:true,balance:100}});
 assert.deepEqual(await lookupAdminReceipt(q,'other','bonus','key'),{receipt:null});
 assert.deepEqual(await lookupAdminReceipt(q,'actor','developer_report','key'),{receipt:null});
});
test('legacy callers without a request key do not create receipts',async()=>{
 const {q,calls}=fixture(),hash=adminIntentHash(['legacy']);
 assert.equal(await readAdminReceipt(q,'actor','bonus',undefined,hash),null);
 await writeAdminReceipt(q,'actor','bonus',undefined,hash,{ok:true});
 assert.equal(calls.length,0);
});


test('PG: retry with same operation ID writes one bonus entry and one developer report; receipts are admin-only',{timeout:60000},async()=>{
 const t=await setup();
 try{
  const admin=await t.login('+79990000001');const client=await t.login('+79995550123');
  const bonusPath='/api/admin/users/'+client.id+'/bonus';
  const bonusId=randomUUID(),bonus={requestId:bonusId,amount:10000,reason:'Изолированный тест повторной операции'};
  const [a,b]=await Promise.all([t.api('POST',bonusPath,bonus,admin.token),t.api('POST',bonusPath,bonus,admin.token)]);
  assert.equal(a.status,200);assert.equal(b.status,200);assert.deepEqual(a.body,b.body);
  assert.equal((await t.db.one<{n:number}>('select count(*)::int n from bonus_entries where user_id=$1 and note=$2',[client.id,bonus.reason]))?.n,1);
  assert.equal((await t.api('POST',bonusPath,{...bonus,amount:20000},admin.token)).status,409);
  const receiptPath='/api/admin/operation-receipts/bonus/'+bonusId;
  assert.deepEqual((await t.api('GET',receiptPath,undefined,admin.token)).body.receipt,a.body);
  assert.equal((await t.api('GET',receiptPath,undefined,client.token)).status,403);
  assert.equal((await t.api('POST',bonusPath,{...bonus,requestId:randomUUID()},admin.token)).status,200);
  assert.equal((await t.db.one<{n:number}>('select count(*)::int n from bonus_entries where user_id=$1 and note=$2',[client.id,bonus.reason]))?.n,2);
  const reportId=randomUUID(),report={requestId:reportId,category:'other',details:'Изолированный тест повтора обращения'};
  const endpoint='/api/admin/developer-reports';
  const first=await t.api('POST',endpoint,report,admin.token),second=await t.api('POST',endpoint,report,admin.token);
  assert.equal(first.status,200);assert.equal(second.status,200);assert.equal(first.body.id,second.body.id);
  assert.equal((await t.db.one<{n:number}>('select count(*)::int n from admin_developer_reports where created_by=$1 and details=$2',[admin.id,report.details]))?.n,1);
  assert.equal((await t.api('POST',endpoint,{...report,details:'Иное независимое обращение'},admin.token)).status,409);
  assert.equal((await t.api('GET','/api/admin/operation-receipts/developer_report/'+reportId,undefined,admin.token)).body.receipt.id,first.body.id);
 }finally{await t.close();}
});
