import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

const expenses='/api/performer/expenses/capability',review='/api/admin/tochka-document-review';
test('finance opt-ins remain independent of other staged modules',{timeout:60000},async()=>{
  const t=await setup({performerExpensesEnabled:true});
  try{
    const master=await t.login('+79996542411','master'),admin=await t.login('+79990000001','admin');
    assert.deepEqual(ok(await t.api('GET',expenses,undefined,master.token)),{enabled:true,version:1});
    assert.deepEqual(ok(await t.api('GET',review+'/capability',undefined,admin.token)),{enabled:false});
    assert.equal((await t.api('GET',review,undefined,admin.token)).status,403);
    assert.equal((await t.api('GET','/api/insurance/group-capability',undefined,admin.token)).status,404);
  }finally{await t.close();}
});

test('both finance opt-ins retain distinct roles and require authentication',{timeout:60000},async()=>{
  const t=await setup({performerExpensesEnabled:true,tochkaDocumentReviewEnabled:true,insuranceGroupPolicy:{maxVehicles:2}});
  try{
    const master=await t.login('+79996542412','master'),admin=await t.login('+79990000001','admin'),owner=await t.login('+79996542413','client');
    for(const path of [expenses,review,review+'/capability','/api/insurance/group-capability'])
      assert.equal((await t.api('GET',path)).status,401,path);
    assert.deepEqual(ok(await t.api('GET',expenses,undefined,master.token)),{enabled:true,version:1});
    assert.deepEqual(ok(await t.api('GET',review+'/capability',undefined,admin.token)),{enabled:true});
    assert.equal((await t.api('GET',review,undefined,master.token)).status,403);
    assert.equal((await t.api('GET',expenses,undefined,owner.token)).status,403);
    assert.deepEqual(ok(await t.api('GET','/api/insurance/group-capability',undefined,owner.token)),{enabled:true,maxVehicles:2});
    const result=ok(await t.api('GET',review+'?limit=1',undefined,admin.token));
    assert.deepEqual(result.items,[]);
    assert.equal(result.coverage,'partial');
    assert.equal(result.settlementConfirmed,false);
  }finally{await t.close();}
});
