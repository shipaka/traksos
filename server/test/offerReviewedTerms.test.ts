import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('reviewed offer terms must match the current bid before assignment', {timeout:90000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const customer=await t.login('+79995774601');
    const master=await t.login('+79995774602','master');
    ok(await t.api('PUT','/api/performer/profile',{kind:'master',name:'Учебный мастер',
      specialties:['electric'],taxStatus:'self_employed',inn:'780000000001'},master.token));
    ok(await t.api('POST','/api/admin/performers/'+master.id+'/verify',{decision:'approved'},admin.token));
    ok(await t.api('POST','/api/performer/line',{lineStatus:'online'},master.token));
    ok(await t.api('PUT','/api/admin/settings/dispatch',{priorityFirst:false},admin.token));
    const {order}=ok(await t.api('POST','/api/orders',{
      service:'electric',zoneId:'spb',paymentMethod:'cash',isSos:false
    },customer.token));
    const base='/api/orders/'+order.id+'/offers';
    ok(await t.api('POST',base,{},master.token));
    const {offers:[initial]}=ok(await t.api('GET',base,undefined,customer.token));
    const choose=base+'/'+initial.id+'/choose';
    const reviewed={price:initial.price,hourPrice:initial.hour_price,etaMinutes:initial.eta_minutes};
    const unchanged=async()=>{
      assert.deepEqual(await t.db.one('select status,performer_id from orders where id=$1',[order.id]),
        {status:'searching',performer_id:null});
      assert.deepEqual(await t.db.one('select status from bids where id=$1',[initial.id]),{status:'active'});
    };
    for(const [col,old,newValue] of [
      ['price',initial.price,initial.price+5000],
      ['hour_price',initial.hour_price,(initial.hour_price??0)+10000],
      ['eta_minutes',initial.eta_minutes,initial.eta_minutes+10]
    ] as const){
      await t.db.query('update bids set '+col+'=$2 where id=$1',[initial.id,newValue]);
      const rejected=await t.api('POST',choose,{reviewed},customer.token);
      assert.equal(rejected.status,409);
      assert.equal(rejected.body.error,'offer_terms_changed');
      await unchanged();
      await t.db.query('update bids set '+col+'=$2 where id=$1',[initial.id,old]);
    }
    await t.db.query('update bids set price=price+5000 where id=$1',[initial.id]);
    const {offers:[latest]}=ok(await t.api('GET',base,undefined,customer.token));
    ok(await t.api('POST',choose,{reviewed:{price:latest.price,hourPrice:latest.hour_price,etaMinutes:latest.eta_minutes}},customer.token));
    assert.deepEqual(await t.db.one('select status,performer_id,call_out_amount from orders where id=$1',[order.id]),
      {status:'accepted',performer_id:master.id,call_out_amount:latest.price});
  }finally{await t.close();}
});
