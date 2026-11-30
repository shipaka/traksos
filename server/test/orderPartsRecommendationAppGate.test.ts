import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup, ok } from './helpers.ts';

test('parts recommendation routes are absent without explicit application opt-in', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const payer=await t.login('+79991230101');
    const path='/api/orders/'+randomUUID()+'/parts-recommendation';
    assert.equal((await t.api('GET',path,undefined,payer.token)).status,404);
    assert.equal((await t.api('POST',path+'/decide',{},payer.token)).status,404);
  } finally {await t.close();}
});

test('opted-in parts API uses actual sessions, exact versions and no financial effects', {timeout:60000}, async()=>{
  const t=await setup({orderPartsRecommendationsEnabled:true});
  try {
    const payer=await t.login('+79991230102'), master=await t.login('+79991230103','master');
    const other=await t.login('+79991230104');
    const vehicle=(await t.db.one<{id:string}>("insert into vehicles(owner_id,brand) values($1,'MAN') returning id",[payer.id]))!.id;
    const order=(await t.db.one<{id:string}>("insert into orders(client_id,created_by,vehicle_id,service,performer_id,status,accepted_at) values($1,$1,$2,'electric',$3,'working',now()) returning id",[payer.id,vehicle,master.id]))!.id;
    const path='/api/orders/'+order+'/parts-recommendation';
    const recommendation={id:randomUUID(),orderId:order,revision:1,rows:[{id:randomUUID(),vehicleId:vehicle,name:'Фильтр',quantity:1,purpose:'Замена'}]};
    const initial=await fetch(t.base+path,{headers:{authorization:'Bearer '+payer.token}});
    assert.equal(initial.status,200);
    assert.equal(initial.headers.get('cache-control'),'no-store');
    assert.deepEqual(await initial.json(),{current:null});
    assert.equal((await t.api('GET',path)).status,401);
    assert.equal((await t.api('GET',path,undefined,other.token)).status,403);
    assert.equal((await t.api('GET',path+'?payer='+other.id,undefined,payer.token)).status,400);
    assert.equal((await t.api('POST',path+'/submit',recommendation,payer.token)).status,403);
    assert.equal((await t.api('POST',path+'/submit',{...recommendation,purchase:true},master.token)).status,400);
    assert.equal(ok(await t.api('POST',path+'/submit',recommendation,master.token)).replayed,false);
    assert.equal(ok(await t.api('POST',path+'/submit',recommendation,master.token)).replayed,true);
    const review={proposalId:recommendation.id,revision:1,rows:[{id:recommendation.rows[0].id,decision:'accept'}]};
    assert.equal((await t.api('POST',path+'/decide',review,other.token)).status,403);
    assert.equal((await t.api('POST',path+'/decide',review,master.token)).status,403);
    assert.equal(ok(await t.api('POST',path+'/decide',review,payer.token)).replayed,false);
    assert.deepEqual(ok(await t.api('GET',path,undefined,master.token)).current.decisions,review.rows);
    assert.equal(ok(await t.api('POST',path+'/submit',{...recommendation,revision:2},master.token)).replayed,false);
    assert.equal((await t.api('POST',path+'/decide',review,payer.token)).status,409);
    assert.equal(ok(await t.api('GET',path,undefined,payer.token)).current.decisions,null);
    assert.deepEqual(await t.db.one('select status,work_amount from orders where id=$1',[order]),{status:'working',work_amount:null});
    assert.equal((await t.db.query('select id from payments where order_id=$1',[order])).length,0);
  } finally {await t.close();}
});
