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
function fixture(stocked=false){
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
  return {store:new ShopReceivingStore(db,authority,evidence,undefined,stocked),rows,o,q,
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

const returnCmd={orderId:order.id,requestId:id(20),expectedVersion:1,legalScope:'legal-1',authorityRevision:'acl-1',
  observation:{kind:'return',observedAt:'2026-12-01T10:30:00Z',evidenceRefs:[id(21)],receiptLineId:id(6),quantity:1}};
function pair(c:Readonly<import('../src/domain/shopSupplierReturn.ts').SupplierReturnContext>){
  const scope={organizationId:id(30),skuId:id(31)};
  const custody={...c,...scope,verified:true,custody:'stocked',stockReceiptRef:id(32),stockEventId:id(33),
    stockVersion:2,stockInitialized:true,stockOnHand:2,stockReserved:0,stockQuarantine:0,
    lineFree:2,lineReserved:0,lineIssued:0,lineQuarantine:0,lineUnavailable:0,procurement:'not_linked'};
  const command={eventId:id(34),expectedVersion:2,action:{kind:'supplier_returned',stockReceiptEventId:id(33),
    returnRef:id(35),quantity:1,reason:'Возврат поставщику'}};
  const binding={...scope,verified:true,actorId:c.actorId,orderId:c.orderId,clientId:c.clientId,
    legalScope:c.legalScope,authorityRevision:c.authorityRevision,receiptLineId:c.receiptLineId,
    sourceEventId:c.sourceEventId,sourceEventHash:c.sourceEventHash,sourceAttestationId:c.sourceAttestationId,
    stockReceiptRef:id(32),stockReceiptEventId:id(33),stockReturnEventId:id(34),returnRef:id(35),
    receivingReturnEventId:c.returnEventId,receivingReturnEventHash:c.returnEventHash,
    receivingVersion:c.receivingVersion,stockVersion:2,quantity:1,stockReason:command.action.reason,procurement:'not_linked'};
  return {custody,scope,command,binding};
}
test('stocked preparation default off; ordinary append cannot use stocked path',async()=>{
  const f=fixture(),h='Bearer token';await f.store.append(actor,h,cmd);
  await assert.rejects(f.store.prepareStockedReturn(f.q,actor,h,returnCmd),status(403));
  const g=fixture(true);await g.store.append(actor,h,cmd);
  await assert.rejects(g.store.append(actor,h,returnCmd),status(403));
  await assert.rejects(g.store.prepareStockedReturn(g.q,actor,h,cmd),status(400));
  assert.equal(g.rows.length,1);
});
test('prepared receiving append writes only after exact pair; capability one shot',async()=>{
  const f=fixture(true),h='Bearer token';await f.store.append(actor,h,cmd);
  const p=await f.store.prepareStockedReturn(f.q,actor,h,returnCmd),x=pair(p.context);
  assert.equal(f.rows.length,1);assert.equal(p.context.sourceEventId,cmd.requestId);
  assert.equal(p.context.returnEventId,returnCmd.requestId);assert.ok(Object.isFrozen(p.context));
  const result=await p.append(x.custody,x.scope,x.command,x.binding);
  assert.equal(result.appliedVersion,2);assert.equal(result.report.lines[0].acceptedNet,1);
  assert.equal(f.rows.length,2);
  await assert.rejects(p.append(x.custody,x.scope,x.command,x.binding),status(409));
  await assert.rejects(f.store.prepareStockedReturn(f.q,actor,h,returnCmd),status(409));
});
test('mismatched pair consumes capability without writing',async()=>{
  const f=fixture(true),h='Bearer token';await f.store.append(actor,h,cmd);
  const p=await f.store.prepareStockedReturn(f.q,actor,h,returnCmd),x=pair(p.context);
  await assert.rejects(p.append(x.custody,x.scope,x.command,{...x.binding,stockReason:'other'}),status(409));
  await assert.rejects(p.append(x.custody,x.scope,x.command,x.binding),status(409));
  assert.equal(f.rows.length,1);
});
test('fresh session, authority and attestation remain mandatory after preparation',async()=>{
  const h='Bearer token';
  for(const revoke of [(f:ReturnType<typeof fixture>)=>f.revoke(),(f:ReturnType<typeof fixture>)=>f.newRevision(),
    (f:ReturnType<typeof fixture>)=>f.unverified()]){
    const f=fixture(true);await f.store.append(actor,h,cmd);
    const p=await f.store.prepareStockedReturn(f.q,actor,h,returnCmd),x=pair(p.context);
    revoke(f);
    await assert.rejects(p.append(x.custody,x.scope,x.command,x.binding));
    assert.equal(f.rows.length,1);
  }
});
test('intervening receiving history change rejects prepared write',async()=>{
  const f=fixture(true),h='Bearer token';await f.store.append(actor,h,cmd);
  const p=await f.store.prepareStockedReturn(f.q,actor,h,returnCmd),x=pair(p.context);
  await f.store.append(actor,h,{...cmd,requestId:id(40),expectedVersion:1,
    observation:{...cmd.observation,lines:[{...cmd.observation.lines[0],lineId:id(41)}]}});
  await assert.rejects(p.append(x.custody,x.scope,x.command,x.binding),status(409));
  assert.equal(f.rows.length,2);
});

test('historical receiving inspection is positive only, does not append or imply stock confirmation',async()=>{
  const f=fixture(true),h='Bearer token';await f.store.append(actor,h,cmd);
  assert.equal(await f.store.inspectStockedReturn(f.q,actor,h,returnCmd),null);
  const p=await f.store.prepareStockedReturn(f.q,actor,h,returnCmd),x=pair(p.context);
  await p.append(x.custody,x.scope,x.command,x.binding);
  const result=await f.store.inspectStockedReturn(f.q,actor,h,returnCmd);
  assert.equal(result?.returnEventId,returnCmd.requestId);assert.equal(result?.observedQuantity,2);
  assert.equal(result?.sourceEventId,cmd.requestId);assert.equal(result?.requestHash,receivingDigest(returnCmd));
  assert.equal(await f.store.inspectStockedReturn(f.q,actor,h,{...returnCmd,
    observation:{...returnCmd.observation,quantity:2}}),null);
  assert.equal(f.rows.length,2);
  f.revoke();await assert.rejects(f.store.inspectStockedReturn(f.q,actor,h,returnCmd),status(403));
});
