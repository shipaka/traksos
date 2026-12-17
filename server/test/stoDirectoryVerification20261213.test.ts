import test from 'node:test';
import assert from 'node:assert/strict';
import {ServiceCenters} from '../src/services/service.ts';
import type {Db} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';

test('approved station verification travels through list and details, without inferring partnership',async()=>{
 const reads:string[]=[];
 const db={query:async(sql:string)=>{
   reads.push(sql);
   if(sql.includes('unnest(c.closed_days)'))return [{day:'2026-12-14'}];
   if(sql.includes('from service_centers'))return [{
     id:'approved-fixture',name:'Учебный СТО',address:'Учебный адрес',lat:59.8,lng:30.3,
     hours:'08:00–21:00',brands:['DAF'],staff:{air:'own'},conditions:[],accepts:[],verification:'approved',
     closed_n:0,load_n:0,rating:null,reviews_n:0,closed_days:[],public_map_opt_in:false,
   }];
   return [];
 }} as unknown as Db;
 const stations=new ServiceCenters(db,null!,null!,null!,()=>new Date('2026-12-13T10:00:00Z'));
 const owner={id:'fixture-owner',roles:['client']} as AuthUser;
 const [row]=await stations.list(owner,{lat:59.8,lng:30.3,need:'air'});
 assert.equal(row?.verification,'approved');
 assert(!Object.hasOwn(row,'partner')&&!Object.hasOwn(row,'public_map_opt_in'));
 const card=await stations.center(owner,'approved-fixture');
 assert.equal(card.verification,'approved');
 assert.deepEqual(card.reviews,[]);
 assert.deepEqual(card.bookingClosedDays,['2026-12-14']);
 assert.equal(Object.hasOwn(row,'bookingClosedDays'),false);
 assert(reads.filter(s=>s.includes('from service_centers')).every(sql=>sql.includes("c.verification='approved' and not c.paused")));
});
