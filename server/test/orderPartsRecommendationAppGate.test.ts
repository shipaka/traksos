import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup, ok } from './helpers.ts';

test('parts recommendation routes are absent without explicit application opt-in', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const payer=await t.login('+79991230101');
    const vehicle=(await t.db.one<{id:string}>("insert into vehicles(owner_id,brand) values($1,'MAN') returning id",[payer.id]))!.id;
    // A real searching order always has a frozen pricing estimate; the
    // ordinary detail route reads it even when the optional module is off.
    const estimate={callOut:500000,hour:200000};
    const order=(await t.db.one<{id:string}>("insert into orders(client_id,created_by,vehicle_id,service,status,estimate) values($1,$1,$2,'electric','searching',$3::jsonb) returning id",[payer.id,vehicle,JSON.stringify(estimate)]))!.id;
    const detail=ok(await t.api('GET','/api/orders/'+order,undefined,payer.token));
    assert.equal(detail.status,'searching');
    assert.equal(detail.limits.usual,estimate.callOut);
    assert.equal(detail.partsRecommendationsAvailable,undefined);
    const path='/api/orders/'+order+'/parts-recommendation';
    assert.equal((await t.api('GET',path,undefined,payer.token)).status,404);
    assert.equal((await t.api('GET',path+'/history',undefined,payer.token)).status,404);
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
    const archived=path+'/history';
    assert.equal((await t.api('GET',archived,undefined,payer.token)).status,409);
    await t.db.query("update orders set status='completed' where id=$1",[order]);
    const closed=ok(await t.api('GET','/api/orders/'+order,undefined,payer.token));
    assert.equal(closed.partsRecommendationsAvailable,false);
    assert.equal(closed.partsRecommendationsArchiveAvailable,true);
    const latest={...recommendation,revision:2};
    assert.deepEqual(ok(await t.api('GET',archived,undefined,payer.token)),{current:{recommendation:latest,decisions:null}});
    assert.deepEqual(ok(await t.api('GET',archived,undefined,master.token)),{current:{recommendation:latest,decisions:null}});
    assert.equal((await t.api('GET',archived)).status,401);
    assert.equal((await t.api('GET',archived,undefined,other.token)).status,403);
    assert.equal((await t.api('GET',archived+'?payer='+other.id,undefined,payer.token)).status,400);
    assert.equal((await t.api('POST',path+'/decide',{...review,revision:2},payer.token)).status,409);
    assert.equal((await t.api('POST',path+'/submit',{...recommendation,revision:3},master.token)).status,409);
    assert.equal((await t.api('POST',archived,{},master.token)).status,404);
    assert.equal((await t.db.query('select id from payments where order_id=$1',[order])).length,0);
    await t.db.query("update vehicles set owner_id=$2 where id=$1",[vehicle,other.id]);
    assert.equal((await t.api('GET',archived,undefined,payer.token)).status,409);

  } finally {await t.close();}
});

test('order detail advertises parts capability only for live direct repair participants', {timeout:60000}, async()=>{
  const t=await setup({orderPartsRecommendationsEnabled:true});
  try {
    const payer=await t.login('+79991230301'), master=await t.login('+79991230302','master');
    const other=await t.login('+79991230303');
    const vehicle=(await t.db.one<{id:string}>("insert into vehicles(owner_id,brand) values($1,'MAN') returning id",[payer.id]))!.id;
    const order=(await t.db.one<{id:string}>("insert into orders(client_id,created_by,vehicle_id,service,performer_id,status,accepted_at) values($1,$1,$2,'electric',$3,'working',now()) returning id",[payer.id,vehicle,master.id]))!.id;
    const path='/api/orders/'+order;
    const available=async(token:string)=>ok(await t.api('GET',path,undefined,token)).partsRecommendationsAvailable;
    assert.equal(await available(payer.token),true);
    assert.equal(await available(master.token),true);
    assert.equal((await t.api('GET',path,undefined,other.token)).status,403);
    await t.db.query("update orders set service='tow' where id=$1",[order]);
    assert.equal(await available(payer.token),false);
    assert.equal((await t.api('GET',path+'/parts-recommendation',undefined,master.token)).status,409);
    await t.db.query("update orders set service='consult' where id=$1",[order]);
    assert.equal(await available(master.token),false);
    assert.equal((await t.api('GET',path+'/parts-recommendation',undefined,payer.token)).status,409);
    await t.db.query("update orders set service='electric',status='en_route' where id=$1",[order]);
    assert.equal(await available(payer.token),false);
    await t.db.query("update orders set status='arrived' where id=$1",[order]);
    assert.equal(await available(payer.token),true);
    await t.db.query("update vehicles set owner_id=$2 where id=$1",[vehicle,other.id]);
    assert.equal(await available(payer.token),false);
    assert.equal(await available(master.token),false);
    assert.equal((await t.api('GET',path+'/parts-recommendation',undefined,payer.token)).status,409);
  } finally {await t.close();}
});
