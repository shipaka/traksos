import test from 'node:test';
import assert from 'node:assert/strict';
import {createShopOffers} from '../src/services/shopOffers.ts';
import type {Queryable} from '../src/db/index.ts';
const id='00000000-0000-4000-8000-000000000001';
const mapping={id,article:'001023',brand:'MAN',price:100000,version:'1'};
const db={query:async()=>[mapping]} as unknown as Queryable;
const part={partId:'1',article:mapping.article,brand:mapping.brand,description:null};
const offer={partId:'1',warehouseId:'1',warehouse:null,supplierPrice:'100',currency:'RUB',quantity:'1',packageSize:'1',unit:null,supplierDeliveryAt:null};
test('supplier outage shares a bounded unknown TTL across sequential and concurrent refreshes',async()=>{
 let now=1000,searches=0,prices=0,fail=true;
 const lookup=createShopOffers({search:async()=>{searches++;if(fail)throw Error('fixture outage');return [part]},offers:async()=>{prices++;return [offer]}},()=>now);
 const unknown=[{id,stock:'unknown'}];
 assert.deepEqual(await Promise.all(Array.from({length:5},()=>lookup(db,[id]))),Array(5).fill(unknown));
 for(let i=0;i<5;i++){now+=10;assert.deepEqual(await lookup(db,[id]),unknown)}
 assert.equal(searches,1);assert.equal(prices,0);
 fail=false;now=15999;assert.deepEqual(await lookup(db,[id]),unknown);assert.equal(searches,1);
 now=16000;assert.deepEqual(await lookup(db,[id]),[{id,stock:'available'}]);assert.equal(searches,2);assert.equal(prices,1);
 now+=179999;assert.deepEqual(await lookup(db,[id]),[{id,stock:'available'}]);assert.equal(searches,2);
 now++;await lookup(db,[id]);assert.equal(searches,3);assert.equal(prices,2);
});
test('price failure stays unknown and changed verified mapping version bypasses stale entry',async()=>{
 let searches=0,prices=0,version='1';
 const current={query:async()=>[{...mapping,version}]} as unknown as Queryable;
 const lookup=createShopOffers({search:async()=>{searches++;return [part]},offers:async()=>{prices++;throw Error('fixture outage')}},()=>1000);
 assert.deepEqual(await lookup(current,[id]),[{id,stock:'unknown'}]);
 assert.deepEqual(await lookup(current,[id]),[{id,stock:'unknown'}]);
 assert.equal(searches,1);assert.equal(prices,1);
 version='2';assert.deepEqual(await lookup(current,[id]),[{id,stock:'unknown'}]);assert.equal(searches,2);assert.equal(prices,2);
});
