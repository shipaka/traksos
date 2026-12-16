import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {NEEDS,WORKS} from '../src/services/service.ts';
import {STO_DETAIL,declaredStoNeed,cleanStoStaff} from '../src/domain/stoSpecialtyDetails.ts';
import {STO_DETAIL as WEB_DETAIL,declaredStoNeed as webDeclared,cleanStoStaff as webClean} from '../../web/src/screens/stoSpecialtyDetails.ts';

test('all 13 explicit specialty subtypes are identical in web and server; no inference from parent',()=>{
  assert.deepEqual(STO_DETAIL,WEB_DETAIL);
  assert.equal(Object.keys(STO_DETAIL).length,13);
  for(const [key,{parent,label}] of Object.entries(STO_DETAIL)){
    assert.ok(key.length<=20);assert.equal(NEEDS[key],label);assert.ok(WORKS.includes(label));
    const parentOnly={[parent]:'own'};
    const childOnly={[key]:'own'};
    const both={[parent]:'invite',[key]:'own'};
    for(const fn of [declaredStoNeed,webDeclared]){
      assert.equal(fn(parentOnly,key),false);assert.equal(fn(childOnly,key),false);assert.equal(fn(both,key),true);
    }
    for(const fn of [cleanStoStaff,webClean]){
      assert.deepEqual(fn({...childOnly,electric:'own'}),{electric:'own'});
      assert.deepEqual(fn(both),both);
    }
  }
});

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
      staff:{refrigeration:'invite',ref_diag:'own',truck_wash:'own',wash_tractor:'invite',electric:'own'}
    },both.token)).center;
    const b=ok(await t.api('PUT','/api/base',{
      name:'Учебная грузовая мойка',address:'Учебная улица, 2',
      staff:{truck_wash:'own',wash_tank:'own',refrigeration:'none',ref_diag:'own'}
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
    assert.deepEqual((await list('ref_diag')).map((x:any)=>x.id),[a.id]);
    assert.deepEqual((await list('wash_tractor')).map((x:any)=>x.id),[a.id]);
    assert.deepEqual((await list('wash_tank')).map((x:any)=>x.id),[b.id]);
    assert.deepEqual(await list('wash_sanitary'),[],'tank wash does not prove sanitation');
    assert.deepEqual(await list('ref_refrigerant'),[],'broad refrigeration does not imply refrigerant capability');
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
    const exact=ok(await book(a.id,'ref_diag'));
    assert.equal(exact.needName,STO_DETAIL.ref_diag.label);
    assert.equal((await book(a.id,'ref_refrigerant')).body.error,'need_unavailable');
    assert.equal((await book(b.id,'wash_sanitary')).body.error,'need_unavailable');
    assert.equal((await book(b.id,'ref_diag')).body.error,'need_unavailable');
    ok(await t.api('PUT','/api/base',{staff:{refrigeration:'none',ref_diag:'own',electric:'own',truck_wash:'own',wash_tractor:'invite'}},both.token));
    const saved=ok(await t.api('GET','/api/base',undefined,both.token)).center.staff;
    assert.equal(saved.ref_diag,undefined);assert.equal(saved.electric,'own');assert.equal(saved.wash_tractor,'invite');
    assert.deepEqual(await list('ref_diag'),[]);
    assert.equal((await book(a.id,'ref_diag')).body.error,'need_unavailable');
    assert.equal(ok(await t.api('GET','/api/bookings/'+exact.id,undefined,customer.token)).needName,STO_DETAIL.ref_diag.label,'historic label remains readable');
    for(const [item,key] of [[cold,'refrigeration'],[cleaning,'truck_wash']] as const){
      assert.equal(item.status,'new');
      const detail=ok(await t.api('GET','/api/bookings/'+item.id,undefined,customer.token));
      assert.equal(detail.need,key);
      assert.equal(detail.needName,labels[key]);
    }
  }finally{await t.close();}
});
