import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {defaultSettings} from '../src/domain/defaults.ts';
import {estimate} from '../src/domain/pricing.ts';
import {calculateCanonicalLocationTariff} from '../src/services/orderLocationCanonicalTariff.ts';
import type {LocationOrderSnapshot} from '../src/domain/orderLocationConsent.ts';
const orderId='00000000-0000-4000-8000-000000000001',ownerId='00000000-0000-4000-8000-000000000002',
  performerId='00000000-0000-4000-8000-000000000003';
const location={lat:59.665,lng:28.284,regionId:'lo',zoneId:'ust'},target={lat:59.576,lng:30.129,regionId:'lo',zoneId:'gat'};
function fixture(opts:{night?:boolean;service?:string;group?:boolean;bid?:boolean;dispatch?:boolean;missing?:boolean;
  revision?:string;settings?:Record<string,unknown>;oldAmount?:number;changedHour?:boolean;discount?:number;orderRevision?:string}={}){
  const service=opts.service??'electric',night=opts.night??false;
  const old=estimate(defaultSettings.pricing,{service,tier:'eco',zoneId:location.zoneId,night,group:false});
  const o:LocationOrderSnapshot={orderId,ownerId,performerId,revision:'r:21',status:'en_route',service,location,
    agreedCallOut:old.callOut,standaloneRoadCall:true,reconsentEligible:true};
  const calls:string[]=[];
  const q={
    async one(sql:string,args:unknown[]=[]){
      if(sql.includes('from orders')){
        calls.push('order');assert.deepEqual(args,[orderId,ownerId,performerId]);
        return {id:orderId,client_id:ownerId,performer_id:performerId,status:o.status,service,night,
          group_trip:opts.group??false,tier:'eco',zone_id:location.zoneId,location_region:location.regionId,
          lat:location.lat,lng:location.lng,estimate:opts.changedHour?{...old,hour:1}:old,
          call_out_amount:opts.oldAmount??old.callOut,revision:opts.orderRevision??'21',case_root_id:null,
          continuation_of:null,consult_of:null,parallel_consent:null,discount_amount:opts.discount??0};
      }
      if(sql.includes('from bids')){calls.push('bid');return opts.bid?{id:'b'}:null;}
      if(sql.includes('from order_dispatch')){calls.push('dispatch');return opts.dispatch===false?null:{id:'d'};}
      if(sql.includes('from settings')){calls.push('settings');assert.match(sql,/for update/);
        return opts.missing?null:{value:opts.settings??{},revision:opts.revision??'9007199254740993'};}
      throw new Error('unexpected one '+sql);
    },
    async query(sql:string,args:unknown[]){
      calls.push('lock');assert.match(sql,/pg_advisory_xact_lock/);assert.deepEqual(args,['traksos-settings:pricing']);return [];
    }
  } as unknown as Queryable;
  return {q,o,calls,old};
}
test('uses existing estimate and accepted tariff parameters without replacing original price',async()=>{
  for(const service of ['electric','tow']){
    for(const night of [true,false]){
      const f=fixture({night,service}),r=await calculateCanonicalLocationTariff(f.q,f.o,target);
      assert.ok(r);assert.equal(r.verified,true);
      assert.equal(r.callOut,estimate(defaultSettings.pricing,{service,tier:'eco',zoneId:'gat',night,group:false}).callOut);
      assert.match(r.tariffRevision,/^t:9007199254740993:[0-9a-f]{64}$/);
      assert.deepEqual(f.calls,['order','bid','dispatch','lock','settings']);
    }
  }
});
test('auction, group, discount and missing direct acceptance fail closed',async()=>{
  for(const opts of [{bid:true},{group:true},{dispatch:false},{discount:100}]){
    const f=fixture(opts);assert.equal(await calculateCanonicalLocationTariff(f.q,f.o,target),null);
    assert.ok(!f.calls.includes('settings'));
  }
});
test('old agreed price or hourly estimate mismatch and stale revision block',async()=>{
  for(const opts of [{oldAmount:1},{changedHour:true},{orderRevision:'22'}]){
    const f=fixture(opts);assert.equal(await calculateCanonicalLocationTariff(f.q,f.o,target),null);
  }
});
test('missing settings or invalid durable revision cannot fall back to defaults',async()=>{
  for(const opts of [{missing:true},{revision:'0'},{revision:'9223372036854775808'}]){
    const f=fixture(opts);assert.equal(await calculateCanonicalLocationTariff(f.q,f.o,target),null);
  }
});
test('invalid tariff input, duplicate zone or changed historical calculation blocks',async()=>{
  for(const settings of [{roundTo:0},{kmRate:-1},{tiers:{}},{zones:[...defaultSettings.pricing.zones,defaultSettings.pricing.zones[0]]},
    {kmRate:defaultSettings.pricing.kmRate+1000}]){
    const f=fixture({settings});assert.equal(await calculateCanonicalLocationTariff(f.q,f.o,target),null);
  }
});
test('same effective tariff with a new durable revision invalidates the old token',async()=>{
  const a=fixture(),b=fixture({revision:'9007199254740994'});
  const x=await calculateCanonicalLocationTariff(a.q,a.o,target),y=await calculateCanonicalLocationTariff(b.q,b.o,target);
  assert.ok(x&&y);assert.equal(x.callOut,y.callOut);assert.notEqual(x.tariffRevision,y.tariffRevision);
});
test('cross region and inconsistent target zone are blocked',async()=>{
  const f=fixture();
  assert.equal(await calculateCanonicalLocationTariff(f.q,f.o,{...target,regionId:'spb',zoneId:'spb'}),null);
  assert.deepEqual(f.calls,[]);
  assert.equal(await calculateCanonicalLocationTariff(f.q,f.o,{...target,zoneId:'vyb'}),null);
});
