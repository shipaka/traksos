import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {OrderContactDriverInbox,type ContactInboxCaps} from '../src/services/orderContactDriverInbox.ts';
import type {ContactDriverViewAuthority,DriverViewProof} from '../src/services/orderContactDriverView.ts';
import type {OrderContactEvent} from '../src/services/orderContactLifecycle.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),driver=id(2),car=id(3),first=id(4),second=id(5);
const actor={userId:driver,sessionHash:'a'.repeat(64)};
const caps:ContactInboxCaps={global:20,actor:10,session:5};
const proof=(orderId:string):DriverViewProof=>({actorId:driver,driverId:driver,viewer:'driver',
  scope:{orderId,clientId:owner,vehicleId:car,scopeEpoch:'g1'}});
function proposal(orderId:string,n:number):OrderContactEvent{
  return {order_id:orderId,client_id:owner,vehicle_id:car,scope_epoch:'g1',assignment_id:id(n),
    request_id:id(n+1),contact_id:driver,actor_id:owner,role:'driver',action:'propose',
    revision:1,expires_ms:'200000',at_ms:'100000'};
}
function accepted(p:OrderContactEvent,n:number):OrderContactEvent{
  return {...p,request_id:id(n),action:'accept',revision:2,actor_id:driver,at_ms:'110000'};
}
function fixture(customCaps=caps){
  let counters=new Map<string,number>(),gate=true,sessionOwner:string|null=owner,now=120000;
  let candidateIds=[second,first],candidateReads=0,changeList=false,changeProof=false,
    denyOrder:string|null=null,invalidLabel=false,failCounter='',proofReads=0;
  let lockOrder:string[]=[];let transactions=0,queries=0;
  const histories=new Map<string,OrderContactEvent[]>([[first,[proposal(first,10)]],
    [second,[proposal(second,20),accepted(proposal(second,20),22)]]]);
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    transactions++;
    const working=new Map(counters);
    const q={async query(sql:string,p:unknown[]=[]){
      queries++;
      if(sql.includes('pg_advisory_xact_lock')){
        lockOrder.push(String(p[0]));return [];
      }
      if(sql.includes('select distinct')){
        candidateReads++;assert.deepEqual(p,[driver,owner,26]);
        const values=changeList&&candidateReads%2===0?[first]:candidateIds;
        return values.map(order_id=>({order_id}));
      }
      if(sql.includes('order by assignment_id,revision')){
        assert.equal(p[1],301);return histories.get(String(p[0]))??[];
      }
      throw Error('unexpected query '+sql);
    },async one(sql:string,p:unknown[]=[]){
      queries++;
      if(sql.includes('join public.sessions')){
        assert.deepEqual(p,[driver,actor.sessionHash]);
        return sessionOwner?{owner_id:sessionOwner}:null;
      }
      if(sql.includes('clock_timestamp())*1000'))return {ms:String(now)};
      if(sql.includes('insert into public.order_contact_driver_budgets')){
        assert.match(sql,/values\('inbox'/);
        const scope=String(p[0]);if(scope===failCounter)throw Error('counter failure');
        assert.notEqual(p[1],actor.sessionHash);assert.notEqual(p[1],driver);
        const key=JSON.stringify(p.slice(0,3)),used=(working.get(key)??0)+1;
        if(used>Number(p[3]))return null;
        working.set(key,used);return {used};
      }
      if(sql.includes('number::text')){
        return {number:invalidLabel?'not an order number':p[0]===first?'42':'43'};
      }
      throw Error('unexpected query '+sql);
    }} as unknown as Queryable;
    const result=await fn(q);counters=working;return result;
  }} as unknown as Db;
  const authority:ContactDriverViewAuthority={async authorize(_q,a,o){
    proofReads++;assert.deepEqual(a,actor);
    if(o===denyOrder)return null;
    const v=proof(o);
    if(changeProof&&proofReads>candidateIds.length)v.scope.scopeEpoch='g2';
    return v;
  }};
  const inbox=new OrderContactDriverInbox(db,{caps:customCaps,identityKey:Buffer.alloc(32,3),
    authority,async verifiedDeployment(){return gate;}});
  return {inbox,histories,counters:()=>[...counters],locks:()=>lockOrder,transactions:()=>transactions,
    queries:()=>queries,disable:()=>{gate=false;},endSession:()=>{sessionOwner=null;},
    replaceCandidates:(ids:string[])=>{candidateIds=ids;},changeList:()=>{changeList=true;},
    changeProof:()=>{changeProof=true;},denyOrder:(v:string)=>{denyOrder=v;},
    invalidLabel:()=>{invalidLabel=true;},failCounter:(s:string)=>{failCounter=s;},setTime:(n:number)=>{now=n;}};
}
test('inbox returns exact own narrow invitations, sorted order locks, three counters',async()=>{
  const f=fixture(),items=await f.inbox.read(actor);
  assert.deepEqual(items?.map(x=>[x.orderNumber,x.view.orderId,x.view.state]),[['42',first,'pending'],['43',second,'accepted']]);
  assert.deepEqual(f.locks(),['order-contact:'+first,'order-contact:'+second]);
  assert.equal(f.counters().length,3);assert.equal(f.transactions(),2);
  assert.deepEqual(Object.keys(items![0]).sort(),['orderNumber','view']);
  assert.ok(items!.every(x=>x.view.viewer==='driver'&&x.view.contactId===driver));
});
test('revoked and old-epoch slots do not appear; expiry remains explicit',async()=>{
  const f=fixture(),p=proposal(first,10),a=accepted(p,12);
  f.histories.set(first,[p,a,{...a,action:'revoke',revision:3,request_id:id(13),at_ms:'115000'}]);
  f.histories.set(second,[{...proposal(second,20),scope_epoch:'old'}]);
  assert.deepEqual(await f.inbox.read(actor),[]);
  const g=fixture();g.setTime(200000);
  assert.deepEqual((await g.inbox.read(actor))?.map(x=>[x.view.state,x.view.canAccept]),[['expired',false],['expired',false]]);
});
test('foreign current contact or malformed complete history suppresses entire list',async()=>{
  for(const rows of [[{...proposal(first,10),contact_id:id(99)}],[accepted(proposal(first,10),12)],
    Array.from({length:301},()=>proposal(first,10))]){
    const f=fixture();f.histories.set(first,rows);assert.equal(await f.inbox.read(actor),null);
  }
  const f=fixture();f.invalidLabel();assert.equal(await f.inbox.read(actor),null);
});
test('candidate overflow or duplicates fail before order locks',async()=>{
  for(const ids of [[first,first],Array.from({length:26},(_,i)=>id(100+i))]){
    const f=fixture();f.replaceCandidates(ids);assert.equal(await f.inbox.read(actor),null);
    assert.deepEqual(f.locks(),[]);assert.equal(f.counters().length,3);
  }
});
test('changed candidates or authority, and denial for one order, return no partial list',async()=>{
  for(const mode of ['changeList','changeProof'] as const){
    const f=fixture();f[mode]();assert.equal(await f.inbox.read(actor),null);
  }
  const f=fixture();f.denyOrder(second);assert.equal(await f.inbox.read(actor),null);
});
test('budget reservation is independent of projection and rolls back on partial denial',async()=>{
  const f=fixture({...caps,session:1});assert.ok(await f.inbox.read(actor));
  const saved=f.counters();assert.equal(await f.inbox.read(actor),null);assert.deepEqual(f.counters(),saved);
  const g=fixture();g.failCounter('session');assert.equal(await g.inbox.read(actor),null);assert.deepEqual(g.counters(),[]);
});
test('invalid input, disabled deployment and revoked session deny before counters',async()=>{
  const f=fixture();assert.equal(await f.inbox.read({...actor,sessionHash:'bad'}),null);assert.equal(f.transactions(),0);
  for(const mode of ['disable','endSession'] as const){
    const g=fixture();g[mode]();assert.equal(await g.inbox.read(actor),null);assert.deepEqual(g.counters(),[]);
  }
});
