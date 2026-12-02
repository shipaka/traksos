import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {readPreferenceReceipt} from '../../web/src/screens/shopBrandPreferenceView.ts';
const path='/api/shop/brand-preferences',receipt=path+'/receipt';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const cmd={category:'brakes',expectedVersion:0,requestId:id(81),brands:['Fixture A']};

test('receipt decoder rejects unbound acknowledgement and malformed unresolved',()=>{
  const applied={category:'brakes',version:1,brands:['Fixture A']};
  const current={category:'brakes',version:2,brands:[]};
  assert.deepEqual(readPreferenceReceipt({status:'confirmed',applied,current},cmd),{status:'confirmed',current});
  assert.deepEqual(readPreferenceReceipt({status:'unresolved'},cmd),{status:'unresolved'});
  for(const raw of [{status:'unresolved',applied},{status:'confirmed',applied:{...applied,brands:[]},current},
    {status:'confirmed',applied,current:{...current,version:0}},{status:'confirmed',applied,current:{...current,category:'engine'}}])
    assert.equal(readPreferenceReceipt(raw,cmd),null);
});

test('read-only receipt uses same account and exact payload; original and latest revisions remain distinct',{timeout:60000},async()=>{
  const t=await setup({shopBrandPreferenceFixtures:true});
  try{
    const a=await t.login('+79996541081'),b=await t.login('+79996541082');
    await t.app.settings.set('shop',{enabled:true},null);
    await t.db.query("insert into shop_products(category,name,price,brand,active) values('brakes','Fixture brake',100,'Fixture A',true)");
    const check=(body:unknown,token:string)=>t.api('POST',receipt,body,token);
    assert.deepEqual(ok(await check(cmd,a.token)),{status:'unresolved'});
    assert.deepEqual(ok(await t.api('GET',path+'?category=brakes',undefined,a.token)),{category:'brakes',version:0,brands:[]});
    const first=ok(await t.api('PUT',path,cmd,a.token));
    assert.deepEqual(ok(await check(cmd,a.token)),{status:'confirmed',...first});
    const next=ok(await t.api('PUT',path,{...cmd,expectedVersion:1,requestId:id(82),brands:[]},a.token));
    assert.deepEqual(ok(await check(cmd,a.token)),{status:'confirmed',applied:first.applied,current:next.current});
    assert.deepEqual(ok(await check(cmd,b.token)),{status:'unresolved'});
    assert.equal((await check({...cmd,brands:[]},a.token)).status,409);
    assert.equal((await check({...cmd,userId:b.id},a.token)).status,400);
    assert.equal((await t.api('POST',receipt+'?x=1',cmd,a.token)).status,400);
    assert.equal((await t.db.query('select revision from shop_brand_preference_revisions where user_id=$1',[a.id])).length,2);
    assert.equal((await t.db.query('select revision from shop_brand_preference_revisions where user_id=$1',[b.id])).length,0);
    await t.app.settings.set('shop',{enabled:false},null);
    assert.equal((await check(cmd,a.token)).status,400);
  }finally{await t.close();}
});

test('receipt is not mounted without separate fixture opt-in',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996541083');
    await t.app.settings.set('shop',{enabled:true},null);
    assert.equal((await t.api('POST',receipt,cmd,a.token)).status,404);
  }finally{await t.close();}
});
