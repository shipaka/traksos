import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OnsiteService} from '../src/services/onsite.ts';
import type {Db} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import type {Notifier} from '../src/services/notify.ts';
import type {OrdersService} from '../src/services/orders.ts';

const priorOwner='old-owner',currentOwner='current-owner',oldMaster='master-old',newMaster='master-new';
const master=(id:string)=>({id,roles:['master'],status:'active',owner_id:null} as AuthUser);
const vehicleId='truck';
const oldOrder={id:'old-order',client_id:priorOwner,performer_id:oldMaster,vehicle_id:vehicleId,status:'completed',brand:'Scania',model:'R',year:2013};
const newOrder={id:'new-order',client_id:currentOwner,performer_id:newMaster,vehicle_id:vehicleId,status:'working',brand:'Scania',model:'S',year:2018};
function fixture(owner:string){
  const liveVehicle={id:vehicleId,owner_id:owner,brand:'Scania',model:'S',year:2018,plate:'NEW-PLATE',trailer_plate:'NEW-TRAILER',fixed_by_name:'Current employee'};
  const historical=[
    {id:'old-completed',vehicle_id:vehicleId,client_id:priorOwner,status:'completed',result_note:'old tenant historical result'},
    {id:'new-completed',vehicle_id:vehicleId,client_id:currentOwner,status:'completed',result_note:'new tenant confidential result'},
  ];
  const orders=[oldOrder,newOrder];
  const db={one:async(sql:string,params:unknown[])=>{
    if(sql.startsWith('select * from orders where id='))return orders.find(o=>o.id===params[0])??null;
    if(sql.includes('from order_dispatch'))return null;
    if(sql.includes('from users where id='))return {id:params[0],name:'Owner'};
    if(sql.includes('count(*) filter'))return {done:1,performers:1};
    if(sql.includes('from vehicles v left join users u')){
      if(params[0]!==vehicleId)return null;
      if(/v\.owner_id\s*=\s*\$(\d+)/.test(sql)&&liveVehicle.owner_id!==params[Number(sql.match(/v\.owner_id\s*=\s*\$(\d+)/)![1])-1])return null;
      const {owner_id,...visible}=liveVehicle;return visible;
    }
    if(sql.includes('from performer_blocks'))return null;
    throw Error('Unexpected read: '+sql);
  },query:async(sql:string,params:unknown[])=>{
    if(sql.includes('from reviews r')||sql.includes('unnest(x.site_flags)'))return [];
    if(sql.includes('from orders x left join users u')){
      const ownerParam=sql.match(/x\.client_id\s*=\s*\$(\d+)/);
      return historical.filter(x=>x.vehicle_id===params[0]&&x.id!==params[2]&&(!ownerParam||x.client_id===params[Number(ownerParam[1])-1]));
    }
    throw Error('Unexpected query: '+sql);
  }};
  return new OnsiteService(db as unknown as Db,{} as Notifier,{} as OrdersService);
}
test('historical assigned master cannot see transferred vehicle live data or new tenant history',async()=>{
  const card=await fixture(currentOwner).clientCard(master(oldMaster),oldOrder.id);
  assert.deepEqual(card.vehicle,{brand:'Scania',model:'R',year:2013,plate:null,from:'order'});
  assert.deepEqual(card.history.map((x:any)=>x.id),['old-completed']);
});
test('currently assigned master sees only own tenant live vehicle and repair history',async()=>{
  const card=await fixture(currentOwner).clientCard(master(newMaster),newOrder.id);
  assert.equal(card.vehicle.plate,'NEW-PLATE');
  assert.deepEqual(card.history.map((x:any)=>x.id),['new-completed']);
});
test('unrelated master still has no access to either client card',async()=>{
  const f=fixture(currentOwner);
  for(const order of [oldOrder,newOrder])await assert.rejects(f.clientCard(master('unrelated'),order.id),{status:403});
});
