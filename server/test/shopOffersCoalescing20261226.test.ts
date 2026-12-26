import test from 'node:test';
import assert from 'node:assert/strict';
import {createShopOffers} from '../src/services/shopOffers.ts';
import type {Queryable} from '../src/db/index.ts';
const mapping={article:'001023',brand:'MAN',version:'1'};
const part={partId:'1',article:mapping.article,brand:mapping.brand,description:null};
const offer={partId:'1',warehouseId:'1',warehouse:null,supplierPrice:'100',currency:'RUB',quantity:'1',packageSize:'1',unit:null,supplierDeliveryAt:null};
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002',c='00000000-0000-4000-8000-000000000003';
const query=(row:{id:string;article:string;brand:string;price:number;version:string})=>({query:async()=>[row]} as unknown as Queryable);
test('concurrent distinct SKUs share exact supplier source but evaluate each local retail price',async()=>{
 let searches=0,prices=0,now=1000;
 const lookup=createShopOffers({search:async()=>{searches++;return [part]},offers:async()=>{prices++;return [offer]}},()=>now);
 const first=query({...mapping,id:a,price:10000}),second=query({...mapping,id:b,price:9999});
 assert.deepEqual(await Promise.all([lookup(first,[a]),lookup(second,[b])]),[[{id:a,stock:'available'}],[{id:b,stock:'unknown'}]]);
 assert.equal(searches,1);assert.equal(prices,1);
 // No persistent raw cache for a separate, later lookup. Each result has its old TTL.
 assert.deepEqual(await lookup(query({...mapping,id:c,price:10000}),[c]),[{id:c,stock:'available'}]);
 assert.equal(searches,2);assert.equal(prices,2);
 now+=15000;assert.deepEqual(await lookup(second,[b]),[{id:b,stock:'unknown'}]);
 assert.equal(searches,3);assert.equal(prices,3);
});
test('changed version, different brand and different raw article never share an in-flight source',async()=>{
 let searches=0,prices=0;
 const lookup=createShopOffers({search:async()=>{searches++;return [part]},offers:async()=>{prices++;return [offer]}},()=>1000);
 const rows=[{...mapping,id:a,price:10000},{...mapping,id:b,price:10000,version:'2'},{...mapping,id:c,price:10000,brand:'Volvo'}];
 assert.deepEqual(await Promise.all(rows.map(r=>lookup(query(r),[r.id]))),[[{id:a,stock:'available'}],[{id:b,stock:'available'}],[{id:c,stock:'unavailable'}]]);
 assert.equal(searches,3);assert.equal(prices,2);
 const next=createShopOffers({search:async()=>{searches++;return [part]},offers:async()=>{prices++;return [offer]}},()=>1000);
 await Promise.all([next(query(rows[0]),[a]),next(query({...rows[1],article:'001-023',version:'1'}),[b])]);
 assert.equal(searches,5);assert.equal(prices,4);
});
test('shared failed price response is still unknown and both per-SKU caches retry at their existing TTL',async()=>{
 let now=1000,searches=0,prices=0,fail=true;
 const lookup=createShopOffers({search:async()=>{searches++;return [part]},offers:async()=>{prices++;if(fail)throw Error('fixture outage');return [offer]}},()=>now);
 const first=query({...mapping,id:a,price:10000}),second=query({...mapping,id:b,price:10000});
 const refresh=()=>Promise.all([lookup(first,[a]),lookup(second,[b])]);
 assert.deepEqual(await refresh(),[[{id:a,stock:'unknown'}],[{id:b,stock:'unknown'}]]);
 assert.equal(searches,1);assert.equal(prices,1);
 fail=false;now=15999;await refresh();assert.equal(prices,1);
 now=16000;assert.deepEqual(await refresh(),[[{id:a,stock:'available'}],[{id:b,stock:'available'}]]);assert.equal(searches,2);assert.equal(prices,2);
});
