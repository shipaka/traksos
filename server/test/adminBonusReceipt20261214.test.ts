import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,TEST_DB} from './helpers.ts';

function assertDisposable(){
 const url=new URL(TEST_DB);
 assert.ok(['127.0.0.1','localhost','[::1]'].includes(url.hostname)&&/^\/traksos_test(?:[_-][a-zA-Z0-9_-]+)?$/.test(url.pathname),
   'bonus receipt tests require a disposable local traksos_test database');
}
test('PG: keyed bonus replay returns original receipt without duplicate ledger or audit',{timeout:60000},async()=>{
 assertDisposable();
 const t=await setup();
 try{
  const owner=await t.login('+79990000001'),client=await t.login('+79995550123'),other=await t.login('+79995550124');
  const path='/api/admin/users/'+client.id+'/bonus', requestId=randomUUID();
  const reason='Изолированная проверка повтора бонусов', body={requestId,amount:10000,reason};
  const receiptPath=path+'/receipts/'+requestId;
  assert.deepEqual((await t.api('GET',receiptPath,undefined,owner.token)).body,{receipt:null});
  const [a,b,c]=await Promise.all([t.api('POST',path,body,owner.token),t.api('POST',path,{...body,requestId:requestId.toUpperCase()},owner.token),t.api('POST',path,body,owner.token)]);
  assert.equal(a.status,200);assert.equal(b.status,200);assert.equal(c.status,200);
  assert.deepEqual(a.body,b.body);assert.deepEqual(a.body,c.body);
  const ledger=async()=> (await t.db.one<{n:number}>('select count(*)::int n from bonus_entries where user_id=$1 and note=$2',[client.id,reason]))?.n;
  const audit=async()=> (await t.db.one<{n:number}>("select count(*)::int n from audit_log where actor_id=$1 and action='client.bonus' and target=$2",[owner.id,client.id]))?.n;
  assert.equal(await ledger(),1);assert.equal(await audit(),1);
  assert.deepEqual((await t.api('GET',receiptPath,undefined,owner.token)).body,{receipt:a.body});
  assert.equal((await t.api('GET',receiptPath,undefined,client.token)).status,403);
  assert.deepEqual((await t.api('GET','/api/admin/users/'+other.id+'/bonus/receipts/'+requestId,undefined,owner.token)).body,{receipt:null});
  assert.equal((await t.api('POST',path,{...body,amount:20000},owner.token)).status,409);
  assert.equal((await t.api('POST',path,{...body,reason:'Другая причина'},owner.token)).status,409);
  assert.equal((await t.api('POST','/api/admin/users/'+other.id+'/bonus',body,owner.token)).status,409);
  assert.equal(await ledger(),1);assert.equal(await audit(),1);
  const next=await t.api('POST',path,{...body,requestId:randomUUID()},owner.token);
  assert.equal(next.status,200);assert.equal(next.body.balance,a.body.balance+body.amount);
  assert.deepEqual((await t.api('POST',path,body,owner.token)).body,a.body,'old receipt is not a new grant even after a later operation');
  assert.equal(await ledger(),2);assert.equal(await audit(),2);
  assert.equal((await t.db.one<{n:number}>('select count(*)::int n from admin_bonus_receipts where actor_id=$1',[owner.id]))?.n,2);
 }finally{await t.close();}
});
test('PG: failed receipt insert rolls back bonus and audit together',{timeout:60000},async()=>{
 assertDisposable();
 const t=await setup();
 try{
  const owner=await t.login('+79990000001'),client=await t.login('+79995550123');
  const reason='Учебная ошибка записи квитанции',requestId=randomUUID(),path='/api/admin/users/'+client.id+'/bonus';
  await t.db.exec(`create function reject_bonus_fixture_receipt() returns trigger language plpgsql as $$
    begin raise exception 'bonus receipt fixture rollback'; end $$;
    create trigger reject_bonus_fixture_receipt before insert on admin_bonus_receipts
    for each row execute function reject_bonus_fixture_receipt();`);
  assert.equal((await t.api('POST',path,{amount:10000,reason,requestId},owner.token)).status,500);
  assert.equal((await t.db.one<{n:number}>('select count(*)::int n from bonus_entries where user_id=$1 and note=$2',[client.id,reason]))?.n,0);
  assert.equal((await t.db.one<{n:number}>("select count(*)::int n from audit_log where action='client.bonus' and target=$1",[client.id]))?.n,0);
  assert.deepEqual((await t.api('GET',path+'/receipts/'+requestId,undefined,owner.token)).body,{receipt:null});
 }finally{await t.close();}
});
