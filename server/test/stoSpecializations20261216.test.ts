import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {NEEDS,WORKS} from '../src/services/service.ts';

test('independent stationary refrigeration and truck wash specialties: actual HTTP profile, search and booking',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const customer=await t.login('+79991112233');
    const both=await t.login('+79995556677','service');
    const wash=await t.login('+79995556678','service');
    const labels={refrigeration:'Рефрижераторы и холодильные установки',truck_wash:'Грузовая автомойка'};
    for(const [key,label] of Object.entries(labels)){
      assert.equal(NEEDS[key],label);
      assert.ok(WORKS.includes(label));
    }
    const a=ok(await t.api('PUT','/api/base',{
      name:'Учебный холодильный сервис',address:'Учебная улица, 1',
      staff:{refrigeration:'invite',truck_wash:'own',electric:'own'}
    },both.token)).center;
    const b=ok(await t.api('PUT','/api/base',{
      name:'Учебная грузовая мойка',address:'Учебная улица, 2',
      staff:{truck_wash:'own',refrigeration:'none'}
    },wash.token)).center;
    const list=async(need:string)=>ok(await t.api('GET','/api/services?need='+need,undefined,customer.token));
    assert.deepEqual(await list('truck_wash'),[],'unverified locations remain private');
    for(const center of [a,b])ok(await t.api('POST','/api/admin/services/'+center.id+'/verify',{decision:'approved'},admin.token));
    assert.deepEqual((await list('refrigeration')).map((x:any)=>x.id),[a.id]);
    assert.deepEqual((await list('electric')).map((x:any)=>x.id),[a.id]);
    assert.deepEqual((await list('truck_wash')).map((x:any)=>x.id).sort(),[a.id,b.id].sort());
    assert.equal((await list('refrigeration'))[0].staff.refrigeration,'invite');
    assert.equal((await list('refrigeration'))[0].knowsBrand,null);
    assert.deepEqual(await list('engine'),[],'wash is not general repair');
    const card=ok(await t.api('GET','/api/services/'+a.id,undefined,customer.token));
    assert.equal(card.staff.truck_wash,'own');
    assert.equal(card.staff.refrigeration,'invite');
    const day=new Date(t.clock.now().getTime()+3*3600000).toISOString().slice(0,10);
    const book=(center:string,need:string)=>t.api('POST','/api/services/'+center+'/book',{
      need,day,arrival:'self',comment:'Учебное описание симптомов без марки установки'
    },customer.token);
    const refused=await book(b.id,'refrigeration');
    assert.equal(refused.status,400);
    assert.equal(refused.body.error,'need_unavailable');
    const cold=ok(await book(a.id,'refrigeration'));
    const cleaning=ok(await book(b.id,'truck_wash'));
    for(const [item,key] of [[cold,'refrigeration'],[cleaning,'truck_wash']] as const){
      assert.equal(item.status,'new');
      const detail=ok(await t.api('GET','/api/bookings/'+item.id,undefined,customer.token));
      assert.equal(detail.need,key);
      assert.equal(detail.needName,labels[key]);
    }
  }finally{await t.close();}
});
