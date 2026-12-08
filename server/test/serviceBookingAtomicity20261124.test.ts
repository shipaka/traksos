import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';

// STO-BOOKING-STATE-ACL-20261124. Actual HTTP + temporary PostgreSQL,
// every person, truck, bank amount and center below are synthetic.
test('СТО: concurrent replies, steps, confirmation and cancellation are one-shot', {timeout:120_000}, async () => {
  const t=await setup();
  try {
    const admin=await t.login('+79990000001');
    const owner=await t.login('+79996841002');
    const service=await t.login('+79996841003','service');
    const center=ok(await t.api('PUT','/api/base',{
      name:'Контрольная рембаза конкурентных заявок',
      address:'Санкт-Петербург, учебная стоянка 12',
      staff:{electric:'own'},accepts:['quick','day']
    },service.token)).center;
    ok(await t.api('POST',`/api/admin/services/${center.id}/verify`,{
      decision:'approved'
    },admin.token));
    const vehicle=ok(await t.api('POST','/api/vehicles',{
      brand:'Scania',model:'R',year:2018,plate:'А911АА178'
    },owner.token));
    const day=new Date(t.clock.now().getTime()+3*3600_000).toISOString().slice(0,10);
    const create=()=>t.api('POST',`/api/services/${center.id}/book`,{
      vehicleId:vehicle.id,need:'electric',day,arrival:'self'
    },owner.token);
    const first=ok(await create());
    const invalidDay=await t.api('POST',`/api/services/${center.id}/book`,{
      vehicleId:vehicle.id,need:'electric',day:'2026-12-35',arrival:'self'
    },owner.token);
    assert.equal(invalidDay.status,400,'impossible calendar date is rejected before PostgreSQL insert');
    const prototypeNeed=await t.api('POST',`/api/services/${center.id}/book`,{
      vehicleId:vehicle.id,need:'__proto__',day,arrival:'self'
    },owner.token);
    assert.equal(prototypeNeed.status,400,'inherited JavaScript prototype keys are not valid repair jobs');
    assert.equal(ok(await t.api('GET','/api/services?need=__proto__',undefined,owner.token)).length,0,
      'catalog cannot invent support for an unsupported work category');

    const dual=async(path:string,body:unknown,token:string)=>{
      const [left,right]=await Promise.all([
        t.api('POST',path,body,token),t.api('POST',path,body,token)
      ]);
      const statuses=[left.status,right.status].sort();
      assert.deepEqual(statuses,[200,409],
        path+' must have one committed state transition, not two 200s: '+
        JSON.stringify([left,right]));
      return left.status===200?left.body:right.body;
    };

    await dual(`/api/base/bookings/${first.id}/respond`,{
      action:'accept',time:'14:30'
    },service.token);
    assert.equal(ok(await t.api('GET',`/api/bookings/${first.id}`,undefined,owner.token)).status,'expected');
    await dual(`/api/base/bookings/${first.id}/status`,{status:'arrived'},service.token);
    await dual(`/api/base/bookings/${first.id}/ready`,{works:['Электрика']},service.token);
    const invoice=ok(await t.api('POST',`/api/base/bookings/${first.id}/invoice`,{
      amount:200_000,partsAmount:0
    },service.token));
    assert.equal(invoice.status,'invoiced');
    await dual(`/api/bookings/${first.id}/confirm`,{
      agree:true,stars:5,text:'Работы сверены'
    },owner.token);
    assert.equal(ok(await t.api('GET',`/api/bookings/${first.id}`,undefined,owner.token)).status,'closed');

    const second=ok(await create());
    await dual(`/api/base/bookings/${second.id}/respond`,{
      action:'clarify',q:'Уточните модель генератора'
    },service.token);
    await dual(`/api/bookings/${second.id}/answer`,{
      text:'Установлен новый генератор'
    },owner.token);
    const third=ok(await create());
    await dual(`/api/bookings/${third.id}/cancel`,{},owner.token);
    assert.equal(ok(await t.api('GET',`/api/bookings/${third.id}`,undefined,owner.token)).status,'cancelled');

    // A forged fromOrderId must NEVER silently be ignored and must not
    // grant a master-referral discount for a center the master never advised.
    const unrelated=ok(await t.api('POST','/api/orders',{
      service:'electric',vehicleId:vehicle.id,zoneId:'spb',
      description:'Учебная диагностика перед СТО'
    },owner.token)).order;
    const forged=await t.api('POST',`/api/services/${center.id}/book`,{
      vehicleId:vehicle.id,need:'electric',day,arrival:'self',
      fromOrderId:unrelated.id
    },owner.token);
    assert.equal(forged.status,403,
      'Only a real recommendation to this exact workshop can activate a referral');
    assert.equal((await t.api('POST',`/api/admin/bookings/${first.id}/paid`,{
      reference:'FORGED-PAYOUT'
    },owner.token)).status,403,
    'only administrative users can record an external STO payout');
  } finally {await t.close();}
});

test('СТО: former fleet driver loses booking and archive on vehicle transfer', {timeout:120_000}, async () => {
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const ownerA=await t.login('+79996842001');
    const ownerB=await t.login('+79996842002');
    const driver=await t.login('+79996842003','driver');
    const service=await t.login('+79996842004','service');
    const center=ok(await t.api('PUT','/api/base',{
      name:'Учебная СТО для проверки отзыва',
      address:'Санкт-Петербург, учебная ремзона 45',
      staff:{electric:'own'}
    },service.token)).center;
    ok(await t.api('POST',`/api/admin/services/${center.id}/verify`,{
      decision:'approved'
    },admin.token));
    const carBody=(plate:string)=>({brand:'DAF',model:'XF',year:2016,plate});
    const carA=ok(await t.api('POST','/api/vehicles',carBody('А912АА178'),ownerA.token));
    const carB=ok(await t.api('POST','/api/vehicles',carBody('А913АА178'),ownerB.token));
    const qrA=ok(await t.api('GET','/api/fleet',undefined,ownerA.token))
      .cars.find((x:any)=>x.id===carA.id).qrCode;
    const qrB=ok(await t.api('GET','/api/fleet',undefined,ownerB.token))
      .cars.find((x:any)=>x.id===carB.id).qrCode;
    ok(await t.api('POST','/api/qr/'+qrA+'/join',{},driver.token));
    const day=new Date(t.clock.now().getTime()+3*3600_000).toISOString().slice(0,10);
    const booking=ok(await t.api('POST',`/api/services/${center.id}/book`,{
      vehicleId:carA.id,need:'electric',day,arrival:'self'
    },driver.token));
    assert.equal(booking.status,'new');
    assert.equal((await t.api('GET',`/api/bookings/${booking.id}`,undefined,driver.token)).status,200);
    assert.ok(ok(await t.api('GET','/api/bookings',undefined,driver.token))
      .some((x:any)=>x.id===booking.id));

    ok(await t.api('POST',`/api/fleet/vehicles/${carA.id}/new-qr`,{},ownerA.token));
    ok(await t.api('POST','/api/qr/'+qrB+'/join',{},driver.token));
    assert.equal((await t.api('GET',`/api/bookings/${booking.id}`,undefined,driver.token)).status,403);
    assert.equal(ok(await t.api('GET','/api/bookings',undefined,driver.token))
      .some((x:any)=>x.id===booking.id),false);
    assert.equal((await t.api('POST',`/api/bookings/${booking.id}/cancel`,{},driver.token)).status,404);
    assert.equal((await t.api('POST',`/api/bookings/${booking.id}/answer`,{
      text:'Попытка старого водителя'
    },driver.token)).status,404);
    assert.equal((await t.api('GET',`/api/bookings/${booking.id}`,undefined,ownerA.token)).status,200);
    assert.equal((await t.api('GET',`/api/bookings/${booking.id}`,undefined,ownerB.token)).status,403);
    assert.equal((await t.api('POST',`/api/services/${center.id}/book`,{
      vehicleId:carA.id,need:'electric',day,arrival:'self'
    },driver.token)).status,404,
      'new employer does not own old truck');
    assert.equal((await t.api('POST',`/api/services/${center.id}/book`,{
      need:'electric',day,arrival:'self'
    },driver.token)).status,403,
      'driver without an assigned vehicle cannot book without truck');
    const before=await t.db.one<{n:number}>(
      "select count(*)::int as n from notifications where user_id=$1 and kind='booking'",[driver.id]);
    ok(await t.api('POST',`/api/base/bookings/${booking.id}/respond`,{
      action:'accept',time:'17:20'
    },service.token));
    const after=await t.db.one<{n:number}>(
      "select count(*)::int as n from notifications where user_id=$1 and kind='booking'",[driver.id]);
    assert.equal(after?.n,before?.n,
      'Former driver must not receive old truck/repair data via notification inbox');
    const ownerInbox=await t.db.one<{n:number}>(
      "select count(*)::int as n from notifications where user_id=$1 and kind='booking'",[ownerA.id]);
    assert.ok((ownerInbox?.n??0)>0,'Current fleet owner still receives their workshop alerts');
  }finally{await t.close()}
});


test('СТО: booking civil day survives server timezones and month boundary', {timeout:120_000}, async () => {
  const priorTZ=process.env.TZ;
  const t=await setup();
  try {
    const admin=await t.login('+79990000001');
    const customer=await t.login('+79996843001');
    const service=await t.login('+79996843002','service');
    const center=ok(await t.api('PUT','/api/base',{
      name:'Учебная СТО календаря',
      address:'Санкт-Петербург, учебная стоянка 46',
      staff:{electric:'own'},accepts:['quick','day']
    },service.token)).center;
    ok(await t.api('POST',`/api/admin/services/${center.id}/verify`,{decision:'approved'},admin.token));
    const vehicle=ok(await t.api('POST','/api/vehicles',{
      brand:'Scania',model:'R',year:2018,plate:'А914АА178'
    },customer.token));
    // Both dates are after the fixed test clock; the first of a month
    // must not become the preceding month through a UTC conversion.
    for(const tz of ['UTC','Europe/Moscow','Europe/Stockholm']){
      process.env.TZ=tz;
      for(const day of ['2026-12-08','2027-01-01']){
        const booking=ok(await t.api('POST',`/api/services/${center.id}/book`,{
          vehicleId:vehicle.id,need:'electric',day,arrival:'self',time:'12:00'
        },customer.token));
        assert.equal(booking.whenDay,day,tz+' create');
        const accepted=ok(await t.api('POST',`/api/base/bookings/${booking.id}/respond`,{
          action:'accept',time:'12:00'
        },service.token));
        assert.equal(accepted.whenDay,day,tz+' accept');
        for(const actor of [customer,service]){
          const detail=ok(await t.api('GET',`/api/bookings/${booking.id}`,undefined,actor.token));
          assert.equal(detail.whenDay,day,tz+' detail');
        }
        const list=ok(await t.api('GET','/api/bookings',undefined,customer.token));
        assert.equal(list.find((x:any)=>x.id===booking.id)?.whenDay,day,tz+' customer list');
        const cabinet=ok(await t.api('GET','/api/base',undefined,service.token));
        assert.equal(cabinet.groups.expected.find((x:any)=>x.id===booking.id)?.whenDay,day,tz+' STO calendar source');
      }
    }
  } finally {
    if(priorTZ===undefined)delete process.env.TZ;else process.env.TZ=priorTZ;
    await t.close();
  }
});
