import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {HttpError,type AuthUser} from '../src/http/router.ts';
import {ShopReceivingStore,receivingAppendInput,receivingDigest,validateReceivingEvidence,type ReceivingAuthority,type ReceivingEvidence} from '../src/services/shopReceivingStore.ts';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:id(1),phone:'fixture',name:null,roles:['client'],status:'active',owner_id:null};
const order={id:id(2),client_id:actor.id,created_by:actor.id,vehicle_id:null,status:'ready',
  created_at:new Date('2026-12-01T09:00:00Z'),items:[{productId:id(3),name:'Filter',brand:'A',article:'123',qty:5,price:100,inStock:false}]};
const cmd={orderId:order.id,requestId:id(4),expectedVersion:0,legalScope:'legal-1',authorityRevision:'acl-1',
  observation:{kind:'batch',observedAt:'2026-12-01T10:00:00Z',evidenceRefs:[id(5)],lines:[
    {lineId:id(6),orderProductId:id(3),brand:'A',article:'123',quantity:2,condition:'intact',decision:'accepted',evidenceRefs:[id(7)]}]}};
const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
function fixture(){
  const o=structuredClone(order);let allowed=true,verified=true,revision='acl-1',legal='legal-1',session=true;
  const rows:Record<string,unknown>[]=[];
  const one=async(sql:string,p:unknown[]=[])=>{
    if(sql.includes('from users u join sessions'))return session?{id:actor.id}:null;
    if(sql.includes('from shop_orders'))return p[0]===o.id?o:null;
    if(sql.includes('clock_timestamp() as at'))return {at:new Date('2026-12-01T11:00:00Z')};
    throw Error('Unexpected one: '+sql);
  };
  const query=async(sql:string,p:unknown[]=[])=>{
    if(sql.includes('from shop_receiving_events'))return rows;
    if(sql.includes('insert into shop_receiving_events')){
      const [orderId,sequence,event_id,actor_id,legal_scope,authority_revision,snapshot_hash,request_hash,event_hash,payload,attestation_id]=p;
      assert.equal(orderId,o.id);
      rows.push({sequence,event_id,actor_id,legal_scope,authority_revision,snapshot_hash,request_hash,event_hash,
        payload:JSON.parse(payload as string),attestation_id});return [];
    }
    throw Error('Unexpected query: '+sql);
  };
  const q={one,query} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const authority:ReceivingAuthority=async(tx,r)=>{
    assert.equal(tx,q);
    return allowed?{orderId:r.orderId,clientId:r.clientId,actorId:r.actorId,operation:r.operation,
      legalScope:legal,authorityRevision:revision,permitted:true}:null;
  };
  const evidence:ReceivingEvidence=async(tx,r)=>{
    assert.equal(tx,q);
    return verified?{orderId:r.orderId,actorId:r.actorId,legalScope:r.legalScope,eventDigest:r.eventDigest,
      references:[...r.references],attestationId:r.event.eventId,verified:true}:null;
  };
  return {store:new ShopReceivingStore(db,authority,evidence),rows,o,
    deny:()=>{allowed=false;},revoke:()=>{session=false;},unverified:()=>{verified=false;},
    newRevision:()=>{revision='acl-2';},newLegal:()=>{legal='legal-2';}};
}
test('command cannot provide server-assigned actor, sequence or event id; digest is stable',()=>{
  assert.ok(receivingAppendInput.safeParse(cmd).success);
  assert.equal(receivingAppendInput.safeParse({...cmd,observation:{...cmd.observation,actorId:id(8)}}).success,false);
  assert.equal(receivingDigest({a:1,b:[2,3]}),receivingDigest({b:[2,3],a:1}));
});
test('attestation requires exact scope, digest and every reference',()=>{
  const expected={orderId:order.id,actorId:actor.id,legalScope:'legal-1',eventDigest:'a'.repeat(64),references:[id(5),id(7)]};
  const verified={...expected,attestationId:id(8),verified:true};
  assert.equal(validateReceivingEvidence(verified,expected),id(8));
  for(const delta of [{references:[id(5),id(5)]},{eventDigest:'b'.repeat(64)},{actorId:id(8)},{verified:false}])
    assert.equal(validateReceivingEvidence({...verified,...delta},expected),null);
});
test('same request acknowledges original version, different payload or stale CAS fails',async()=>{
  const f=fixture(),h='Bearer token';
  const first=await f.store.append(actor,h,cmd);
  assert.equal(first.appliedVersion,1);
  assert.equal(first.report.lines[0].acceptedNet,2);
  assert.equal(f.rows.length,1);
  assert.deepEqual(await f.store.append(actor,h,cmd),first);
  await assert.rejects(f.store.append(actor,h,{...cmd,observation:{...cmd.observation,evidenceRefs:[]}}),status(409));
  await assert.rejects(f.store.append(actor,h,{...cmd,requestId:id(9)}),status(409));
  const read=await f.store.read(actor,h,{orderId:order.id});
  assert.equal(read.version,1);
  assert.equal(JSON.stringify(read).includes(id(5)),false);
  assert.equal(JSON.stringify(read).includes(id(7)),false);
});
test('unverified observations, future dates, revoked sessions and current authority fail closed',async()=>{
  const h='Bearer token',f=fixture();
  f.unverified();
  await assert.rejects(f.store.append(actor,h,cmd),status(403));
  assert.equal(f.rows.length,0);
  await assert.rejects(f.store.append(actor,h,{...cmd,observation:{...cmd.observation,observedAt:'2026-12-02T10:00:00Z'}}),status(400));
  f.revoke();
  await assert.rejects(f.store.read(actor,h,{orderId:order.id}),status(403));
  const g=fixture();g.deny();
  await assert.rejects(g.store.read(actor,h,{orderId:order.id}),status(404));
});
test('changed legal scope, authority revision or original order cannot reuse accepted observations',async()=>{
  const h='Bearer token',f=fixture();
  await f.store.append(actor,h,cmd);
  f.newRevision();
  await assert.rejects(f.store.append(actor,h,cmd),status(409));
  f.newLegal();
  await assert.rejects(f.store.read(actor,h,{orderId:order.id}),status(409));
  const g=fixture();await g.store.append(actor,h,cmd);g.o.items[0].qty=6;
  await assert.rejects(g.store.read(actor,h,{orderId:order.id}),status(409));
});
