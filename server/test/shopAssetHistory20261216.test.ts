import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('purchase history isolates trailer and truck IDs, including archived trailer history',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const owner=await t.login('+79996663901');
    const other=await t.login('+79996663902');
    ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true,pickup:true},admin.token));
    const product=ok(await t.api('POST','/api/admin/shop/products',{category:'trailer_ebs',name:'Учебный датчик',price:10000,stock:10},admin.token));
    const createTrailer=(token:string,plate:string)=>t.api('POST','/api/me/mini-trailers',{brand:'BPW',model:'Учебный',year:2020,plate},token);
    const a=ok(await createTrailer(owner.token,'AA1010'));
    const b=ok(await createTrailer(owner.token,'AA2020'));
    const foreign=ok(await createTrailer(other.token,'AA3030'));
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},owner.token));
    const buy=(asset:Record<string,string>)=>t.api('POST','/api/shop/orders',{items:[{productId:product.id,qty:1}],delivery:'pickup',...asset},owner.token);
    const one=ok(await buy({garageTrailerId:a.id}));
    const two=ok(await buy({garageTrailerId:b.id}));
    const truck=ok(await buy({vehicleId:car.id}));
    const history=async(query:string,token=owner.token)=>ok(await t.api('GET','/api/shop/history?'+query,undefined,token));
    assert.deepEqual((await history('trailerId='+a.id)).items.map((x:any)=>x.id),[one.id]);
    assert.deepEqual((await history('trailerId='+b.id)).items.map((x:any)=>x.id),[two.id]);
    assert.deepEqual((await history('vehicleId='+car.id)).items.map((x:any)=>x.id),[truck.id]);
    assert.equal((await history('trailerId='+a.id+'&page=1')).items.length,0);
    for(const page of ['NaN','Infinity','-Infinity','bad']){
      const res=await t.api('GET','/api/shop/history?page='+page,undefined,owner.token);
      assert.equal(res.status,400);
      assert.equal(res.body.error,'bad_page');
    }
    assert.equal((await t.api('GET','/api/shop/history?trailerId='+foreign.id,undefined,owner.token)).status,403);
    assert.equal((await t.api('GET','/api/shop/history?trailerId='+a.id,undefined,other.token)).status,403);
    assert.equal((await t.api('GET','/api/shop/history?trailerId='+a.id+'&vehicleId='+car.id,undefined,owner.token)).status,400);
    ok(await t.api('POST','/api/me/mini-trailers/'+a.id+'/archive',{revision:a.revision,archived:true},owner.token));
    assert.deepEqual((await history('trailerId='+a.id)).items.map((x:any)=>x.id),[one.id]);
    assert.equal((await buy({garageTrailerId:a.id})).status,403,'archived trailer remains history-only');
  }finally{await t.close();}
});

test('delivery with master cannot reserve a part for a different selected truck',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const owner=await t.login('+79996663911');
    const master=await t.login('+79996663912','master');
    ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true,withMaster:true},admin.token));
    const product=ok(await t.api('POST','/api/admin/shop/products',{category:'electric',name:'Учебная деталь',price:10000,stock:3},admin.token));
    const a=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},owner.token));
    const b=ok(await t.api('POST','/api/vehicles',{brand:'MAN',model:'TGX'},owner.token));
    const repair=ok(await t.api('POST','/api/orders',{service:'electric',brand:'DAF',vehicleId:a.id,isSos:true,regionId:'spb',zoneId:'spb',lat:59.94,lng:30.34,paymentMethod:'cash'},owner.token)).order;
    // Isolate checkout from dispatch timing; create the accepted repair fixture.
    await t.db.query("update orders set status='accepted',performer_id=$2 where id=$1",[repair.id,master.id]);
    const buy=(vehicleId:string)=>t.api('POST','/api/shop/orders',{items:[{productId:product.id,qty:1}],delivery:'master',orderId:repair.id,vehicleId},owner.token);
    const wrong=await buy(b.id);
    assert.equal(wrong.status,400);
    assert.equal(wrong.body.error,'shop_vehicle_order');
    assert.equal((await t.db.one<{stock:number}>('select stock from shop_products where id=$1',[product.id]))?.stock,3);
    assert.equal((await t.db.query('select id from shop_orders where client_id=$1',[owner.id])).length,0);
    const correct=ok(await buy(a.id));
    assert.equal(correct.vehicleId,a.id);
    assert.equal(correct.orderId,repair.id);
    assert.equal((await t.db.one<{stock:number}>('select stock from shop_products where id=$1',[product.id]))?.stock,2);
  }finally{await t.close();}
});
