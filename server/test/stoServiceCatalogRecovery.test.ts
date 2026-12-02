import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type AuthUser,type Ctx} from '../src/http/router.ts';
import {StoServiceCatalog,nextStoCatalogItems,stoCatalogCommandDigest} from '../src/services/stoServiceCatalog.ts';
import {registerStoServiceCatalogRoutes} from '../src/http/stoServiceCatalogRoutes.ts';
import {catalogRecoveryDigest,StoServiceCatalogRecovery,type StoCatalogRecoveryStorage,type StoCatalogRecoveryFence} from '../../web/src/screens/stoServiceCatalogRecovery.ts';
import {decodeCatalogView,catalogDraft,type CatalogOwnerScope} from '../../web/src/screens/stoServiceCatalogEditorModel.ts';

const scope:CatalogOwnerScope={actorId:'12345678-1234-4234-8234-123456789abc',centerId:'22345678-1234-4234-8234-123456789abc',sessionEpoch:'s1',authorityEpoch:'a1'};
const item={id:'32345678-1234-4234-8234-123456789abc',name:'Диагностика — грузовик',unit:'час',category:'work' as const,
  grossUnitKopecks:12000,tax:{kind:'included' as const,unitTaxKopecks:2000},active:true};
const other={...item,id:'42345678-1234-4234-8234-123456789abc',name:'Деталь',category:'parts' as const,tax:{kind:'unknown' as const}};
const req='catalog-recovery-001',hash=(v:string)=>createHash('sha256').update(v).digest('hex');
const base=decodeCatalogView({kind:'none',centerId:scope.centerId},scope,100);
const body={expectedVersion:0,requestKey:req,items:[item,other]};
const fingerprint='b'.repeat(64);
const observed={kind:'observed',centerId:scope.centerId,requestKey:req,revision:'1',fingerprint};
const view=(revision=1,receivedAt=200,price=12000)=>decodeCatalogView({kind:'catalog',centerId:scope.centerId,revision:String(revision),
  fingerprint:revision===1?fingerprint:'c'.repeat(64),items:[{...item,grossUnitKopecks:price,revision:'1'},{...other,revision:'1'}]},scope,receivedAt);
type Sealed=Parameters<StoCatalogRecoveryStorage['reserve']>[1];
function memory(){
  let stored:Sealed|null=null,fail=false;
  const store:StoCatalogRecoveryStorage={
    async reserve(_slot,candidate){if(!stored)stored=candidate;if(fail)throw Error('unknown commit');return stored;},
    async read(){return stored;},async removeExact(_slot,candidate){
      if(JSON.stringify(stored)!==JSON.stringify(candidate))return false;stored=null;return true;
    }
  };
  return {store,record:()=>stored,fail:()=>{fail=true;}};
}
async function fixture(){
  const m=memory(),key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  let live=true,write=true,receipt=true;
  const fence:StoCatalogRecoveryFence={slot:'catalog-session-0001',scope,key,isCurrent:()=>live,canWrite:()=>write,canReadReceipt:()=>receipt};
  const recovery=new StoServiceCatalogRecovery(m.store);
  return {...m,fence,recovery,revoke:()=>{live=false;},revokeWrite:()=>{write=false;},revokeReceipt:()=>{receipt=false;}};
}
test('compact digest matches server on Unicode and order; changes to tax, price, version or scope change digest',async()=>{
  const d=await catalogRecoveryDigest(scope.centerId,body);
  assert.equal(d,stoCatalogCommandDigest(scope.centerId,{...body,items:[other,item]}));
  for(const changed of [{...body,expectedVersion:1},{...body,requestKey:'catalog-recovery-002'},
    {...body,items:[{...item,grossUnitKopecks:13000},other]},{...body,items:[{...item,tax:{kind:'unknown' as const}},other]}])
    assert.notEqual(await catalogRecoveryDigest(scope.centerId,changed),d);
  assert.notEqual(await catalogRecoveryDigest(scope.actorId,body),d);
});
test('durable reservation admits exactly one dispatch across concurrent controllers; no raw catalog in sealed record',async()=>{
  const f=await fixture();let sends=0;
  const dispatch=(r:StoServiceCatalogRecovery)=>r.dispatch(f.fence,base,body.items,req,true,()=>101,async b=>{
    sends++;assert.deepEqual(b,body);assert.ok(Object.isFrozen(b.items[0].tax));assert.ok(f.record());return 'ack';
  });
  const result=await Promise.allSettled([dispatch(f.recovery),dispatch(new StoServiceCatalogRecovery(f.store))]);
  assert.equal(result.filter(x=>x.status==='fulfilled').length,1);assert.equal(sends,1);
  assert.ok(!JSON.stringify(f.record()).includes(item.name));assert.ok(!JSON.stringify(f.record()).includes(req));
});
test('unknown reservation commit and revoked write block dispatch; pending retained',async()=>{
  const f=await fixture();f.fail();let sends=0;
  await assert.rejects(f.recovery.dispatch(f.fence,base,body.items,req,true,()=>101,async()=>{sends++;}));
  assert.equal(sends,0);assert.ok(f.record());
  const g=await fixture();g.revokeWrite();
  await assert.rejects(g.recovery.dispatch(g.fence,base,body.items,req,true,()=>101,async()=>{sends++;}));
  assert.equal(sends,0);assert.equal(g.record(),null);
});
test('restart inspects only compact lookup, missing receipt keeps record and exact fresh match clears it',async()=>{
  const f=await fixture();await f.recovery.dispatch(f.fence,base,body.items,req,true,()=>101,async()=>{});
  const restarted=new StoServiceCatalogRecovery(f.store);
  const missing=await restarted.inspect(f.fence,async lookup=>{
    assert.deepEqual(lookup,{expectedVersion:0,requestKey:req,commandDigest:stoCatalogCommandDigest(scope.centerId,body)});
    return {kind:'not_observed',centerId:scope.centerId};
  },()=>150);
  assert.equal(missing?.kind,'not_observed');assert.equal(await missing?.reconcile(view(),201,true),false);assert.ok(f.record());
  const found=await restarted.inspect(f.fence,async()=>observed,()=>150);
  assert.equal(found?.kind,'observed');
  assert.equal(await found?.reconcile(view(1,149),201,false),false);
  assert.equal(await found?.reconcile(view(1,200,13000),201,false),false);
  assert.equal(await found?.reconcile(view(),201,false),true);assert.equal(f.record(),null);
});
test('changed slot or epoch, receipt revocation and newer snapshot require exact scope and explicit consent',async()=>{
  const f=await fixture();await f.recovery.dispatch(f.fence,base,body.items,req,true,()=>101,async()=>{});
  const read=async()=>observed;
  await assert.rejects(f.recovery.inspect({...f.fence,slot:'catalog-session-0002'},read,()=>150));
  await assert.rejects(f.recovery.inspect({...f.fence,scope:{...scope,authorityEpoch:'a2'}},read,()=>150));
  const result=await f.recovery.inspect(f.fence,read,()=>150);
  assert.equal(await result?.reconcile(view(2),201,false),false);
  assert.equal(await result?.reconcile(view(2),30150,true),false);
  f.revokeReceipt();await assert.rejects(result!.reconcile(view(2),201,true));assert.ok(f.record());
});
test('server compact receipt verifies original immutable row and refuses mismatched digest',async()=>{
  const payload=JSON.stringify({centerId:scope.centerId,revision:'1',items:nextStoCatalogItems([],body.items,1)});
  const row={center_id:scope.centerId,version:'1',author_id:scope.actorId,request_key:req,payload,fingerprint:hash(payload)};
  const q={async one(sql:string){
    if(sql.includes('from users'))return {id:scope.actorId};
    if(sql.includes('from service_centers'))return {owner_id:scope.actorId};
    if(sql.includes('from sessions'))return {ok:1};
    return row;
  },async query(){throw Error('unexpected write');}} as unknown as Queryable;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){return fn(q);}} as unknown as Db;
  const service=new StoServiceCatalog(db),user:AuthUser={id:scope.actorId,roles:['service'],phone:'',name:null,status:'active',owner_id:null};
  const lookup={expectedVersion:0,requestKey:req,commandDigest:stoCatalogCommandDigest(scope.centerId,body)};
  let checks=0;const authority={async authorize(){checks++;return true;}};
  assert.deepEqual(await service.receiptByDigest(user,hash('token'),scope.centerId,lookup,authority),{...observed,fingerprint:row.fingerprint});
  assert.equal(checks,2);
  assert.deepEqual(await service.receiptByDigest(user,hash('token'),scope.centerId,{...lookup,commandDigest:'0'.repeat(64)},authority),
    {kind:'not_observed',centerId:scope.centerId});
  await assert.rejects(service.receiptByDigest(user,hash('token'),scope.centerId,lookup,{async authorize(){return false;}}),{status:403});
});
test('compact route requires separate opt-in and shares historical receipt budget',async()=>{
  const db={driver:'pg',async one(){throw Error('must not access DB');}} as unknown as Db;
  let calls=0;
  const options={enabled:true,budget:{async consume(){throw Error('wrong budget');}},receipt:{
    authority:{async authorize(){throw Error('unexpected ACL call');}},budget:{async consume(){calls++;return false;}}}};
  const path='/api/sto-service-catalog/'+scope.centerId+'/receipt-digest';
  const off=new Router();registerStoServiceCatalogRoutes(off,db,options);assert.equal(off.match('POST',path),null);
  const r=new Router();registerStoServiceCatalogRoutes(r,db,{...options,receipt:{...options.receipt,compact:true}});
  const m=r.match('POST',path);assert.ok(m);
  const lookup={expectedVersion:0,requestKey:req,commandDigest:stoCatalogCommandDigest(scope.centerId,body)};
  const c={user:{id:scope.actorId,status:'active',roles:['service']},req:{headers:{authorization:'Bearer test-token'}},
    query:new URLSearchParams(),params:{centerId:scope.centerId},body:lookup,rawBody:JSON.stringify(lookup)} as unknown as Ctx;
  await assert.rejects(m.route.handler(c),{status:429});assert.equal(calls,1);
  await assert.rejects(m.route.handler({...c,rawBody:' '.repeat(513)}),{status:400});assert.equal(calls,1);
});
