import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';

test('private multi-supplier observations retain historical prices without modifying the retail catalog',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const customer=await t.login('+79996663931');
    const registry='/api/admin/shop/suppliers';
    const list=ok(await t.api('GET',registry,undefined,admin.token));
    assert.ok(list.items.some((x:any)=>x.code==='autokontinent'));
    assert.equal(list.liveOffers,false);
    assert.equal(list.automaticOrders,false);
    assert.equal((await t.api('GET',registry,undefined,customer.token)).status,403);
    const registration={code:'test-supplier',name:'Учебный поставщик'};
    assert.deepEqual(ok(await t.api('POST',registry,registration,admin.token)),registration);
    assert.deepEqual(ok(await t.api('POST',registry,registration,admin.token)),registration);
    assert.equal((await t.api('POST',registry,{...registration,name:'Другой'},admin.token)).status,409);
    assert.equal((await t.api('POST',registry,{code:'forbidden',name:'Другой'},customer.token)).status,403);
    ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
    const createProduct=(name:string)=>t.api('POST','/api/admin/shop/products',{category:'socket',name,price:160000,stock:5},admin.token);
    const p=ok(await createProduct('Учебная розетка')),other=ok(await createProduct('Другая розетка'));
    const path='/api/admin/shop/products/'+p.id+'/supplier-observations';
    const data={observationId:randomUUID(),supplierCode:'autokontinent',article:'TEST-101',warehouse:'Учебный склад',
      priceKopecks:110000,availability:'reported_available',observedAt:new Date(Date.now()-120000).toISOString(),sourceNote:'Учебное подтверждение'};
    const save=(value:unknown)=>t.api('POST',path,value,admin.token);
    const twice=await Promise.all([save(data),save(data)]);
    assert.ok(twice.map(ok).every(x=>x.id===data.observationId));
    assert.equal((await save({...data,priceKopecks:120000})).status,409);
    assert.equal((await save({...data,observationId:randomUUID(),supplierCode:'unknown'})).status,400);
    assert.equal((await save({...data,observationId:randomUUID(),observedAt:'2099-01-01T00:00:00Z'})).status,400);
    assert.equal((await save({...data,observationId:randomUUID(),sourceNote:''})).status,400);
    const second=ok(await save({...data,observationId:randomUUID(),priceKopecks:125000,observedAt:new Date(Date.now()-60000).toISOString()}));
    const third=ok(await save({...data,observationId:randomUUID(),supplierCode:registration.code,priceKopecks:null,availability:'unknown',observedAt:new Date(Date.now()-30000).toISOString()}));
    const history=async(query='')=>ok(await t.api('GET',path+query,undefined,admin.token));
    assert.deepEqual((await history()).items.map((x:any)=>x.id),[third.id,second.id,data.observationId]);
    assert.deepEqual((await history('?supplier=autokontinent')).items.map((x:any)=>x.priceKopecks),[125000,110000]);
    assert.equal((await history('?before='+second.id)).items.length,1);
    assert.equal((await t.api('GET',path+'?supplier=test-supplier&before='+second.id,undefined,admin.token)).status,400);
    assert.equal((await t.api('GET','/api/admin/shop/products/'+other.id+'/supplier-observations?before='+second.id,undefined,admin.token)).status,400);
    assert.equal((await t.api('GET',path,undefined,customer.token)).status,403);
    assert.equal((await t.api('POST',path,data,customer.token)).status,403);
    const retail=ok(await t.api('GET','/api/shop/selection?ids='+p.id,undefined,customer.token)).products[0];
    assert.equal(retail.price,160000);
    assert.equal(retail.stock,5);
    assert.ok(!JSON.stringify(retail).includes('TEST-101'));
    assert.equal((await t.db.query("select id from audit_log where action='shop.supplier_observation' and target=$1",[p.id])).length,3);
  }finally{await t.close();}
});
