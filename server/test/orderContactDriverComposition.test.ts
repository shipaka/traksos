import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Router,type AuthUser,type Ctx,HttpError} from '../src/http/router.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {registerOrderContactDriverPilot} from '../src/http/orderContactDriverComposition.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const orderId=id(1),ownerId=id(2),path='/api/orders/'+orderId+'/contact-driver';
const token='a'.repeat(43);
const owner:AuthUser={id:ownerId,phone:'private',name:null,roles:['client'],status:'active',owner_id:null};
const cap={global:20,actor:10,session:5,actor_order:3};
function fixture(enabled:boolean){
  let gates=0,queries=0;
  const q={async query(){queries++;return [];},async one(){queries++;throw Error('gate must deny first');}} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const router=new Router();
  const config={enabled,db,auth:{async authenticate(){return owner;}},caps:{read:cap,change:cap,withdraw:cap},
    identityKey:Buffer.alloc(32,7),async verifiedDeployment(){gates++;return false;}};
  return {router,config,register:()=>registerOrderContactDriverPilot(router,config),gates:()=>gates,queries:()=>queries};
}
test('default-off composition registers nothing and does not touch DB',()=>{
  const f=fixture(false);assert.equal(f.register(),false);assert.equal(f.router.match('GET',path),null);
  assert.equal(f.gates(),0);assert.equal(f.queries(),0);
});
test('explicit registration still fails closed at live gate through actual budget path',async()=>{
  const f=fixture(true);assert.equal(f.register(),true);
  const m=f.router.match('GET',path)!;
  const ctx={params:m.params,query:new URLSearchParams(),headers:{authorization:'Bearer '+token},
    user:owner,body:{},rawBody:''} as Ctx;
  await assert.rejects(m.route.handler(ctx),(e:unknown)=>e instanceof HttpError&&e.status===404);
  assert.equal(f.gates(),1);assert.equal(f.queries(),1);
  assert.throws(()=>f.register());
});
test('mini and absent gate cannot compose enabled pilot',()=>{
  const f=fixture(true);
  assert.throws(()=>registerOrderContactDriverPilot(f.router,{...f.config,db:{...f.config.db,driver:'mini'}}));
  assert.equal(f.router.match('POST',path),null);
});
