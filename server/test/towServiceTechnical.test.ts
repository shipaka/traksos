import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup, ok } from './helpers.ts';
import { Router } from '../src/http/router.ts';
import { TowServiceDisclosure } from '../src/services/towServiceDisclosure.ts';
import { TowServiceTechnical } from '../src/services/towServiceTechnical.ts';
import { technicalView,technicalFingerprint } from '../src/domain/towServiceTechnical.ts';
import { registerTowServiceTechnicalRoutes } from '../src/http/towServiceTechnicalRoutes.ts';

test('technical projection is an allowlist, not a diagnosis or free text export',()=>{
  const v=technicalView('tractor','engine');
  assert.deepEqual(v,{transportedKind:'tractor',requestedRepairCategory:'engine'});
  assert.deepEqual(technicalView('private registration','phone +79999999999'),{transportedKind:null,requestedRepairCategory:null});
  const basis=randomUUID();
  assert.equal(technicalFingerprint(basis,v),technicalFingerprint(basis,v));
  assert.notEqual(technicalFingerprint(basis,v),technicalFingerprint(basis,technicalView('tractor','brakes')));
  assert.notEqual(technicalFingerprint(basis,v),technicalFingerprint(randomUUID(),v));
});

test('technical consent is separate, scoped and invalidated by observed data change',{timeout:90000},async()=>{
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg');
    const owner=await t.login('+79997807201'),tow=await t.login('+79997807202','tow');
    const base=await t.login('+79997807203','service'),stranger=await t.login('+79997807204','service');
    const admin=await t.login('+79990000001');
    const vehicle=ok(await t.api('POST','/api/vehicles',{brand:'Scania',model:'R',year:2014},owner.token));
    const address='Санкт-Петербург, Московское шоссе, 20';
    const order=ok(await t.api('POST','/api/orders',{
      service:'tow',zoneId:'spb',regionId:'spb',vehicleId:vehicle.id,
      address:'Санкт-Петербург, Софийская улица, 60',destination:address,
      description:'private free text',paymentMethod:'cash',cargo:'tractor',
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
    ok(await t.api('POST','/api/base/bookings/'+booking.id+'/respond',{action:'accept'},base.token));
    const disclosure=new TowServiceDisclosure(t.db,()=>t.clock.now());
    const technical=new TowServiceTechnical(t.db,()=>t.clock.now());
    const read=()=>technical.read(base.id,booking.id,order.id);
    const preview=()=>technical.preview(owner.id,booking.id,order.id);
    await assert.rejects(read,/handoff_disclosure_not_granted/);
    const initial=await disclosure.preview(owner.id,booking.id,order.id),basis=randomUUID();
    await disclosure.grant(owner.id,booking.id,order.id,basis,initial.scopeHash,true);
    assert.equal(await read(),null);
    const p=await preview(),decision=randomUUID();
    assert.deepEqual(p.view,{transportedKind:'tractor',requestedRepairCategory:'electric'});
    await assert.rejects(()=>technical.grant(owner.id,booking.id,order.id,decision,'0'.repeat(64),true),/data_changed/);
    await technical.grant(owner.id,booking.id,order.id,decision,p.dataHash,true);
    await technical.grant(owner.id,booking.id,order.id,decision,p.dataHash,true);
    assert.deepEqual(await read(),{bookingId:booking.id,towOrderId:order.id,view:p.view});
    await assert.rejects(()=>technical.read(stranger.id,booking.id,order.id),/scope_unavailable/);
    await t.db.query('update orders set cargo=$2 where id=$1',[order.id,'semitrailer']);
    assert.equal(await read(),null);
    await t.db.query('update orders set cargo=$2 where id=$1',[order.id,'tractor']);
    assert.equal(await read(),null);
    assert.equal((await preview()).activeDecision,null);
    const next=randomUUID();
    await technical.grant(owner.id,booking.id,order.id,next,(await preview()).dataHash,true);
    await technical.revoke(owner.id,next);
    await technical.revoke(owner.id,next);
    assert.equal(await read(),null);
    await technical.grant(owner.id,booking.id,order.id,randomUUID(),(await preview()).dataHash,true);
    await disclosure.revoke(owner.id,basis);
    await assert.rejects(read,/disclosure_not_granted/);
    const newBase=await disclosure.preview(owner.id,booking.id,order.id);
    await disclosure.grant(owner.id,booking.id,order.id,randomUUID(),newBase.scopeHash,true);
    assert.equal(await read(),null);
    const r=new Router();
    const path='/api/bookings/'+booking.id+'/tow-handoff/'+order.id+'/technical';
    registerTowServiceTechnicalRoutes(r,t.db,()=>t.clock.now());
    assert.equal(r.match('GET',path),null);
    registerTowServiceTechnicalRoutes(r,t.db,()=>t.clock.now(),true);
    assert.ok(r.match('GET',path));
  }finally{await t.close();}
});
