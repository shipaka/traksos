import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {normalizeStoLimits,stoVehicleFit,validStoDimension,STO_VEHICLE_TYPES,STO_DIMENSIONS} from '../src/domain/stoVehicleLimits.ts';
import {normalizeStoLimits as webNormalize,stoVehicleFit as webFit} from '../../web/src/screens/stoVehicleLimits.ts';
test('vehicle compatibility is explicit and unknown does not mean unlimited',()=>{
 const limits={types:['road_train'],heightCm:420,widthCm:300,lengthCm:1900};
 for(const fn of [stoVehicleFit,webFit]){
   assert.equal(fn({},{}),'not_requested');
   assert.equal(fn({}, {vehicleType:'road_train',heightCm:420}),'unknown');
   assert.equal(fn(limits,{vehicleType:'tractor'}),'mismatch');
   for(const k of STO_DIMENSIONS){
     assert.equal(fn(limits,{[k]:limits[k]}),'declared_match');
     assert.equal(fn(limits,{[k]:limits[k]+1}),'mismatch');
     assert.equal(fn({...limits,[k]:null},{[k]:limits[k]}),'unknown');
   }
   for(const type of STO_VEHICLE_TYPES)assert.equal(fn(limits,{vehicleType:type}),type==='road_train'?'declared_match':'mismatch');
   assert.equal(fn({heightCm:400},{vehicleType:'road_train',heightCm:401}),'mismatch');
 }
 const malformed={types:['private','tractor','tractor'],heightCm:0,widthCm:2.5,lengthCm:'400'};
 assert.deepEqual(normalizeStoLimits(malformed),webNormalize(malformed));
 assert.deepEqual(normalizeStoLimits(malformed),{types:['tractor'],heightCm:null,widthCm:null,lengthCm:null});
 for(const v of [0,-1,2.5,NaN,Infinity,'400',10001])assert.equal(validStoDimension(v),false);
});
test('HTTP/PG vehicle limits persist, clear, filter only known mismatch and validate inputs',async()=>{
 const t=await setup();
 try{
  const admin=await t.login('+79990000001');
  const customer=await t.login('+79991112233');
  const a=await t.login('+79995556679','service');
  const b=await t.login('+79995556680','service');
  const limits={types:['road_train'],heightCm:420,widthCm:300,lengthCm:1900};
  const first=ok(await t.api('PUT','/api/base',{name:'Учебный пост',address:'Учебная 1',staff:{truck_wash:'own'},vehicleLimits:limits},a.token)).center;
  const second=ok(await t.api('PUT','/api/base',{name:'Учебная мойка',address:'Учебная 2',staff:{truck_wash:'own'}},b.token)).center;
  for(const c of [first,second])ok(await t.api('POST','/api/admin/services/'+c.id+'/verify',{decision:'approved'},admin.token));
  const read=async(q:string)=>ok(await t.api('GET','/api/services?need=truck_wash&'+q,undefined,customer.token));
  const fitting=await read('vehicleType=road_train&heightCm=420&widthCm=300&lengthCm=1900');
  assert.equal(fitting.find((x:any)=>x.id===first.id).vehicleFit,'declared_match');
  assert.equal(fitting.find((x:any)=>x.id===second.id).vehicleFit,'unknown');
  assert.deepEqual((await read('heightCm=421')).map((x:any)=>x.id),[second.id]);
  assert.deepEqual((await read('vehicleType=tractor')).map((x:any)=>x.id),[second.id]);
  assert.equal((await t.api('GET','/api/services?heightCm=-1',undefined,customer.token)).status,400);
  assert.equal((await t.api('GET','/api/services?vehicleType=bogus',undefined,customer.token)).status,400);
  assert.equal((await t.api('PUT','/api/base',{vehicleLimits:{...limits,heightCm:-1}},a.token)).status,400);
  ok(await t.api('PUT','/api/base',{hours:'10:00–20:00'},a.token));
  assert.deepEqual(ok(await t.api('GET','/api/base',undefined,a.token)).center.vehicle_limits,limits);
  const card=ok(await t.api('GET','/api/services/'+first.id,undefined,customer.token));
  assert.deepEqual(card.vehicleLimits,limits);
  const empty=normalizeStoLimits(null);
  ok(await t.api('PUT','/api/base',{vehicleLimits:empty},a.token));
  assert.deepEqual(ok(await t.api('GET','/api/base',undefined,a.token)).center.vehicle_limits,empty);
  assert.equal((await read('heightCm=421')).find((x:any)=>x.id===first.id).vehicleFit,'unknown');
 }finally{await t.close();}
});
