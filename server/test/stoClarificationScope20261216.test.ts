import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {clientBookingReceipt, type BookingIntent} from '../../web/src/screens/bookingClientReceipt20261213.ts';

test('STO customer answer is bound to the displayed question and rechecked atomically',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const customer=await t.login('+79991112233');
    const station=await t.login('+79995556677','service');
    const center=ok(await t.api('PUT','/api/base',{
      name:'Учебный сервис уточнений',address:'Учебная улица, 1',staff:{electric:'own'}
    },station.token)).center;
    ok(await t.api('POST','/api/admin/services/'+center.id+'/verify',{decision:'approved'},admin.token));
    const day=new Date(t.clock.now().getTime()+3*3600000).toISOString().slice(0,10);
    const booking=ok(await t.api('POST','/api/services/'+center.id+'/book',{
      need:'electric',day,arrival:'self',comment:'Учебная проверка электрики'
    },customer.token));
    const path='/api/bookings/'+booking.id;
    const ask=async(q:string)=>ok(await t.api('POST','/api/base/bookings/'+booking.id+'/respond',{action:'clarify',q},station.token));
    const answer=(text:string,expectedQuestion?:string)=>t.api('POST',path+'/answer',{text,expectedQuestion},customer.token);
    const detail=async()=>ok(await t.api('GET',path,undefined,customer.token));

    await ask('Какой год выпуска?');
    await ask('Какая модель блока?');
    const stale=await answer('2018','Какой год выпуска?');
    assert.equal(stale.status,409);
    assert.equal(stale.body.error,'clarification_changed');
    let current=await detail();
    assert.equal(current.status,'clarify');
    assert.equal(current.clarifyQ,'Какая модель блока?');
    assert.equal(current.clientAnswer,null);
    const accepted=ok(await answer('EBS','Какая модель блока?'));
    assert.equal(accepted.status,'new');
    assert.equal(accepted.clientAnswer,'EBS');

    await ask('Где находится машина?');
    // Simulate a committed station edit precisely between the authorized read
    // and the customer UPDATE, without timing-dependent sleeps.
    const original=t.db.one.bind(t.db);
    let injected=false;
    t.db.one=async <T=Record<string,any>>(sql:string,params?:unknown[]):Promise<T|null>=>{
      if(!injected&&sql.includes("set status='new', client_answer=$2")&&params?.[0]===booking.id){
        injected=true;
        const changed=await original('update service_bookings set clarify_q=$2, client_answer=null, updated_at=now() where id=$1 and status=\'clarify\' returning id',[booking.id,'Какой код ошибки?']);
        assert.ok(changed);
      }
      return original<T>(sql,params);
    };
    try{
      const raced=await answer('На стоянке','Где находится машина?');
      assert.equal(raced.status,409);
      assert.equal(injected,true);
    }finally{t.db.one=original;}
    current=await detail();
    assert.equal(current.status,'clarify');
    assert.equal(current.clarifyQ,'Какой код ошибки?');
    assert.equal(current.clientAnswer,null);

    // Old APKs can still answer without the optional question field.
    const legacy=ok(await answer('SPN 123'));
    assert.equal(legacy.status,'new');
    assert.equal(legacy.clientAnswer,'SPN 123');
  }finally{await t.close();}
});

test('STO web receipt cannot acknowledge a different clarification or a pending answer',()=>{
  const intent:BookingIntent={path:'answer',before:'clarify',expected:'new',answer:'2018',expectedQuestion:'Год?',okText:'Ответ отправлен'};
  assert.equal(clientBookingReceipt({status:'clarify',clarifyQ:'Модель?',clientAnswer:null},intent),'changed');
  assert.equal(clientBookingReceipt({status:'new',clarifyQ:'Модель?',clientAnswer:'2018'},intent),'changed');
  assert.equal(clientBookingReceipt({status:'clarify',clarifyQ:'Год?',clientAnswer:'2018'},intent),'pending');
  assert.equal(clientBookingReceipt({status:'clarify',clarifyQ:'Год?',clientAnswer:null},intent),'pending');
  assert.equal(clientBookingReceipt({status:'new',clarifyQ:'Год?',clientAnswer:'2018'},intent),'confirmed');
  assert.equal(clientBookingReceipt({status:'expected',clarifyQ:'Год?',clientAnswer:'2018'},intent),'confirmed');
});
