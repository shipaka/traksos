import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('shop checkout key serializes 12 concurrent requests, retains original price and fences changed carts',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const customer=await t.login('+79996663921');
    const other=await t.login('+79996663922');
    ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true,pickup:true},admin.token));
    const a=ok(await t.api('POST','/api/admin/shop/products',{category:'electric',name:'Учебный разъём',price:10000,stock:30},admin.token));
    const b=ok(await t.api('POST','/api/admin/shop/products',{category:'electric',name:'Учебный кабель',price:20000,stock:30},admin.token));
    const body={items:[{productId:a.id,qty:2},{productId:b.id,qty:1}],delivery:'pickup'};
    const key='shop-regression-key-01';
    async function send(payload:unknown,requestKey:string|undefined=key,token=customer.token){
      const res=await fetch(t.base+'/api/shop/orders',{method:'POST',
        headers:{'content-type':'application/json',authorization:'Bearer '+token,...(requestKey===undefined?{}:{'idempotency-key':requestKey})},
        body:JSON.stringify(payload)});
      return {status:res.status,body:await res.json()};
    }
    async function receipt(requestKey:string,token=customer.token){
      const res=await fetch(t.base+'/api/shop/checkout-receipt',{headers:{authorization:'Bearer '+token,'idempotency-key':requestKey}});
      return {status:res.status,body:await res.json()};
    }
    assert.equal(ok(await t.api('GET','/api/shop?light=1',undefined,customer.token)).checkoutIdempotencyVersion,1);
    assert.equal((await receipt(key)).status,404);
    const stock=async(id:string)=>(await t.db.one<{stock:number}>('select stock from shop_products where id=$1',[id]))?.stock;
    const rows=await Promise.all(Array.from({length:12},()=>send(body)));
    const orders=rows.map(ok);
    const id=orders[0].id;
    assert.ok(orders.every(o=>o.id===id&&o.total===40000));
    assert.equal(await stock(a.id),28);
    assert.equal(await stock(b.id),29);
    assert.equal((await t.db.query('select id from shop_orders where client_id=$1',[customer.id])).length,1);
    assert.equal((await t.db.query("select id from notifications where user_id=$1 and kind='shop' and data->>'shopOrderId'=$2",[admin.id,id])).length,1);
    const canonical=ok(await send({items:[{productId:b.id,qty:1},{productId:a.id,qty:1},{productId:a.id.toUpperCase(),qty:1}],delivery:'pickup',payment:'on_receipt',comment:' '}));
    assert.equal(canonical.id,id);
    const mismatch=await send({...body,items:[{productId:a.id,qty:3}]});
    assert.equal(mismatch.status,409);
    assert.equal(mismatch.body.error,'idempotency_conflict');
    assert.equal((await send(body,'x')).status,400);
    assert.equal(await stock(a.id),28);
    assert.equal(ok(await receipt(key)).order.id,id);
    assert.equal(ok(await receipt(key)).requestKey,key);
    assert.equal((await receipt(key,other.token)).status,404);
    const another=ok(await send(body,key,other.token));
    assert.notEqual(another.id,id,'same key from another buyer is independent');
    assert.equal(await stock(a.id),26);
    ok(await t.api('PUT','/api/admin/shop/products/'+a.id,{price:99000},admin.token));
    ok(await t.api('PUT','/api/admin/settings/shop',{enabled:false},admin.token));
    const replay=ok(await send(body));
    assert.equal(replay.id,id);
    assert.equal(replay.total,40000);
    assert.equal((await send(body,'shop-regression-key-02')).status,409);
    ok(await t.api('POST','/api/shop/orders/'+id+'/cancel',{},customer.token));
    const cancelled=ok(await send(body));
    assert.equal(cancelled.id,id);
    assert.equal(cancelled.status,'cancelled');
    assert.equal(ok(await receipt(key)).order.status,'cancelled');
    assert.equal(await stock(a.id),28,'cancel restores original reservation; replay does not reserve again');
    assert.ok(!('create_request_key' in cancelled)&&!('create_request_hash' in cancelled));
    ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
    const legacy=ok(await t.api('POST','/api/shop/orders',body,customer.token));
    assert.notEqual(legacy.id,id,'old clients retain existing contract');
  }finally{await t.close();}
});
