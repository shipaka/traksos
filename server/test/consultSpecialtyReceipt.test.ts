import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import { defaultSettings } from '../src/domain/defaults.ts';
import { estimate } from '../src/domain/pricing.ts';
import { ConsultSpecialtyReceipt } from '../src/services/consultSpecialtyReceipt.ts';
import type { ConsultConsent, ConsultScope } from '../src/domain/consultSpecialtyQuote.ts';

const owner='00000000-0000-4000-8000-000000000001',driver='00000000-0000-4000-8000-000000000002',vehicle='00000000-0000-4000-8000-000000000003',quoteId='00000000-0000-4000-8000-000000000004',orderId='00000000-0000-4000-8000-000000000005';
const hash='a'.repeat(64);
const scope:ConsultScope={clientId:owner,actorId:driver,vehicleId:vehicle};
const consent:ConsultConsent={quoteId,specialty:'electric',tariffRevision:'r1',total:95000,accepted:true};
const frozen={...estimate({...defaultSettings.pricing,consult:{...defaultSettings.pricing.consult,price:consent.total}},{service:'consult',tier:'eco',zoneId:'phone',night:false,group:false}),consultSpecialty:'electric',consultQuoteId:quoteId,consultTariffRevision:'r1'};
function fixture(){
  let link:any={id:quoteId,client_id:owner,actor_id:driver,vehicle_id:vehicle,specialty:'electric',tariff_revision:'r1',total:95000,issued_ms:'1000',expires_ms:'2000',consumed_ms:'1500',order_id:orderId};
  let order:any={id:orderId,client_id:owner,created_by:driver,vehicle_id:vehicle,service:'consult',estimate:frozen,client_fee_pct:'0.00',is_sos:false};
  let users:any[]=[{id:owner,roles:['client'],owner_id:null,fleet:{allow:{consult:false}},phone:'+70000000001'},{id:driver,roles:['driver'],owner_id:owner,fleet:null,phone:'+70000000002'}];
  let car:any={id:vehicle,owner_id:owner,driver_id:driver},sessionReads=0,expireOn=Infinity,now='9000';
  const sqls:string[]=[];
  const q={
    async query(sql:string,p:unknown[]=[]){sqls.push(sql);if(sql.includes('from users'))return users.filter(u=>(p[0] as string[]).includes(u.id));throw new Error('unexpected query');},
    async one(sql:string,p:unknown[]=[]){
      sqls.push(sql);
      if(sql.includes('from consult_specialty_quotes'))return link;
      if(sql.includes('from sessions')){assert.deepEqual(p,[hash,driver]);return ++sessionReads>=expireOn?null:{ok:1};}
      if(sql.includes('from vehicles'))return car;
      if(sql.includes('from orders'))return order;
      if(sql.includes('clock_timestamp()'))return {ms:now};
      throw new Error('unexpected query');
    }
  } as unknown as Queryable;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){return fn(q);}} as Db;
  const store=new ConsultSpecialtyReceipt(db,true);
  return {db,sqls,run:(s=scope,c=consent)=>store.read(s,hash,c),
    patchLink:(v:object)=>{link={...link,...v};},removeLink:()=>{link=null;},patchOrder:(v:object)=>{order={...order,...v};},removeOrder:()=>{order=null;},
    moveCar:()=>{car={...car,driver_id:null};},removeDriver:()=>{users=users.filter(u=>u.id!==driver);},
    expire:(n:number)=>{expireOn=n;},setNow:(v:string)=>{now=v;}};
}
test('historical receipt survives quote expiry and subsequent purchase prohibition without current pricing read',async()=>{
  const f=fixture();assert.deepEqual(await f.run(),{kind:'recorded',orderId});
  assert.ok(f.sqls.every(sql=>sql.startsWith('select')));
  assert.ok(!f.sqls.some(sql=>sql.includes('from settings')));
  assert.ok(f.sqls.filter(sql=>sql.includes('from sessions')).length===2);
});
test('default-off receipt does not read database',async()=>{
  const f=fixture();assert.deepEqual(await new ConsultSpecialtyReceipt(f.db).read(scope,hash,consent),{kind:'unknown'});
  assert.equal(f.sqls.length,0);
});
test('missing link or unconsumed quote is never proof of rollback',async()=>{
  const f=fixture();f.removeLink();assert.deepEqual(await f.run(),{kind:'unknown'});
  const g=fixture();g.patchLink({order_id:null,consumed_ms:null});assert.deepEqual(await g.run(),{kind:'unknown'});
});
test('exact original consent and exact current scope are required',async()=>{
  const f=fixture();assert.deepEqual(await f.run(scope,{...consent,total:1}),{kind:'unknown'});
  const g=fixture();assert.deepEqual(await g.run({...scope,vehicleId:null}),{kind:'unknown'});
  const h=fixture();h.patchLink({consumed_ms:'2000'});assert.deepEqual(await h.run(),{kind:'unknown'});
});
test('missing order or changed immutable estimate hides receipt',async()=>{
  const f=fixture();f.removeOrder();assert.deepEqual(await f.run(),{kind:'unknown'});
  const g=fixture();g.patchOrder({estimate:{...frozen,consultSpecialty:'air'}});assert.deepEqual(await g.run(),{kind:'unknown'});
  const h=fixture();h.patchOrder({client_fee_pct:'5.00'});assert.deepEqual(await h.run(),{kind:'unknown'});
});
test('reassignment or lost fleet membership blocks disclosure',async()=>{
  const f=fixture();f.moveCar();assert.deepEqual(await f.run(),{kind:'unknown'});
  const g=fixture();g.removeDriver();assert.deepEqual(await g.run(),{kind:'unknown'});
});
test('expired session or observed clock rollback hides receipt',async()=>{
  for(const n of [1,2]){const f=fixture();f.expire(n);assert.deepEqual(await f.run(),{kind:'unknown'});}
  const g=fixture();g.setNow('1499');assert.deepEqual(await g.run(),{kind:'unknown'});
});
