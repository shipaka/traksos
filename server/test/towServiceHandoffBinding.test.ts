import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup, ok } from './helpers.ts';
import { Router } from '../src/http/router.ts';
import { TowServiceHandoffBinding } from '../src/services/towServiceHandoffBinding.ts';
import { TowServiceDisclosure } from '../src/services/towServiceDisclosure.ts';
import { registerTowServiceHandoffBindingRoutes } from '../src/http/towServiceHandoffBindingRoutes.ts';

test('canonical binding is scoped to the confirmed pair and live consent', {timeout:90000}, async()=>{
  const t=await setup();
  try {
    assert.equal(t.db.driver,'pg','requires real PostgreSQL');
    const owner=await t.login('+79997806201'), tow=await t.login('+79997806202','tow');
    const base=await t.login('+79997806203','service'), stranger=await t.login('+79997806204');
    const admin=await t.login('+79990000001');
    const vehicle=ok(await t.api('POST','/api/vehicles',{brand:'Scania',model:'R',year:2014},owner.token));
    const address='Санкт-Петербург, Московское шоссе, 20';
    const order=ok(await t.api('POST','/api/orders',{
      service:'tow',zoneId:'spb',regionId:'spb',vehicleId:vehicle.id,
      address:'Санкт-Петербург, Софийская улица, 60',destination:address,
      description:'private fixture fault',paymentMethod:'cash',cargo:'tractor',
    },owner.token)).order;
    const center=ok(await t.api('PUT','/api/base',{name:'Fixture STO',address,staff:{electric:'own'},accepts:['quick','long']},base.token)).center;
    ok(await t.api('POST','/api/admin/services/'+center.id+'/verify',{decision:'approved'},admin.token));
    await t.db.query("update orders set status='en_route',performer_id=$2,accepted_at=$3,en_route_at=$3 where id=$1",[order.id,tow.id,t.clock.now()]);
    const rec=ok(await t.api('POST','/api/orders/'+order.id+'/continuations',{target:'sto',summary:'Приёмка'},tow.token));
    ok(await t.api('POST','/api/orders/'+order.id+'/continuations/'+rec.id+'/decision',{approve:true},owner.token));
    const booking=ok(await t.api('POST','/api/services/'+center.id+'/book',{
      vehicleId:vehicle.id,need:'electric',day:'2026-12-02',arrival:'tow',
      caseOrderId:order.id,recommendationId:rec.id,
    },owner.token));
    const binding=new TowServiceHandoffBinding(t.db);
    const readOwner=()=>binding.read(owner.id,'client','order',order.id);
    const readTow=()=>binding.read(tow.id,'tow','order',order.id);
    const readBase=()=>binding.read(base.id,'service','booking',booking.id);
    assert.equal(await readOwner(),null);
    ok(await t.api('POST','/api/base/bookings/'+booking.id+'/respond',{action:'accept'},base.token));
    const expected={bookingId:booking.id,towOrderId:order.id,centerId:center.id,centerName:center.name,centerAddress:address};
    assert.deepEqual(await readOwner(),expected);
    assert.deepEqual(await binding.read(owner.id,'client','booking',booking.id),expected);
    assert.equal(await readTow(),null);
    assert.equal(await readBase(),null);
    assert.equal(await binding.read(stranger.id,'client','order',order.id),null);
    assert.equal(await binding.read(owner.id,'service','booking',booking.id),null);
    const disclosure=new TowServiceDisclosure(t.db,()=>t.clock.now());
    const preview=await disclosure.preview(owner.id,booking.id,order.id), decision=randomUUID();
    await disclosure.grant(owner.id,booking.id,order.id,decision,preview.scopeHash,true);
    assert.deepEqual(await readTow(),expected);
    assert.deepEqual(await readBase(),expected);
    assert.equal(await binding.read(tow.id,'tow','booking',booking.id),null);
    assert.equal(await binding.read(base.id,'service','order',order.id),null);
    await t.db.query('update orders set destination=$2 where id=$1',[order.id,'Changed destination']);
    assert.equal(await readBase(),null);
    assert.equal(await readOwner(),null);
    await t.db.query('update orders set destination=$2 where id=$1',[order.id,address]);
    await disclosure.revoke(owner.id,decision);
    assert.equal(await readTow(),null);
    assert.equal(await readBase(),null);
    const disabled=new Router(), enabled=new Router();
    const path='/api/orders/'+order.id+'/tow-handoff-binding/client';
    registerTowServiceHandoffBindingRoutes(disabled,t.db);
    assert.equal(disabled.match('GET',path),null);
    registerTowServiceHandoffBindingRoutes(enabled,t.db,true);
    const route=enabled.match('GET',path)!;
    assert.ok(route);
    const actor={id:owner.id,phone:'fixture',name:null,roles:['client'],status:'active',owner_id:null};
    const context={params:route.params,user:actor,query:new URLSearchParams()};
    assert.deepEqual(await route.route.handler(context),expected);
    assert.throws(()=>route.route.handler({...context,query:new URLSearchParams('actor=other')}));
    assert.throws(()=>route.route.handler({...context,user:{...actor,owner_id:stranger.id}}));
    assert.throws(()=>route.route.handler({...context,user:{...actor,roles:['admin']}}));
  } finally { await t.close(); }
});
