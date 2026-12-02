import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {setup,ok} from './helpers.ts';
import {buildStoCatalogQuote} from '../src/domain/stoCatalogQuote.ts';
import {nextStoCatalogItems,decodeStoServiceCatalog,lockedStoServiceCatalog,StoServiceCatalog,type StoCatalogInput} from '../src/services/stoServiceCatalog.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';

const centerId='12345678-1234-4234-8234-123456789abc';
const itemId='22345678-1234-4234-8234-123456789abc';
const otherId='32345678-1234-4234-8234-123456789abc';
const item:StoCatalogInput={id:itemId,name:'Диагностика',unit:'час',category:'work',
  grossUnitKopecks:12000,tax:{kind:'included',unitTaxKopecks:2000},active:true};
const other:StoCatalogInput={id:otherId,name:'Деталь',unit:'шт',category:'parts',grossUnitKopecks:3000,tax:{kind:'unknown'},active:true};
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
function row(version=1,items=nextStoCatalogItems([],[item,other],version)){
  const payload=JSON.stringify({centerId,revision:String(version),items});
  return {center_id:centerId,version:String(version),author_id:centerId,request_key:'catalog-request-001',payload,fingerprint:hash(payload)};
}
test('stable item revisions; only changed price gets new revision',()=>{
  const first=nextStoCatalogItems([],[other,item],1);
  const next=nextStoCatalogItems(first,[other,{...item,grossUnitKopecks:15000}],2);
  assert.deepEqual(next.map(i=>[i.id,i.revision]),[[itemId,'2'],[otherId,'1']]);
  assert.equal(first[0].grossUnitKopecks,12000);
});
test('archive explicitly and never reuse archived id',()=>{
  const first=nextStoCatalogItems([],[item,other],1);
  assert.throws(()=>nextStoCatalogItems(first,[other],2));
  const next=nextStoCatalogItems(first,[{...item,active:false},other],2);
  assert.equal(next[0].revision,'2');
  assert.throws(()=>nextStoCatalogItems(next,[item,other],3));
  assert.throws(()=>nextStoCatalogItems(next,[{...item,active:false,name:'Другое'},other],3));
});
test('reject ambiguous identity, tax and client-supplied item revision',()=>{
  for(const items of [[item,item],[{...item,tax:{kind:'included',unitTaxKopecks:12001}}],
    [{...item,revision:'9'}],[{...item,grossUnitKopecks:0.1}],[{...item,id:'not-uuid'}]])
    assert.throws(()=>nextStoCatalogItems([],items,1));
});
test('stored exact payload, digest, scope and item revision validated',()=>{
  const r=row();
  assert.equal(decodeStoServiceCatalog(r,centerId).items.length,2);
  assert.throws(()=>decodeStoServiceCatalog(r,otherId));
  assert.throws(()=>decodeStoServiceCatalog({...r,payload:r.payload+' '},centerId));
  const bad=JSON.parse(r.payload);bad.items[0].revision='2';
  const payload=JSON.stringify(bad);
  assert.throws(()=>decodeStoServiceCatalog({...r,payload,fingerprint:hash(payload)},centerId));
});
test('provider locks stable center then exact latest catalog; stale revision rejected',async()=>{
  const calls:string[]=[];
  const q={async one(sql:string,params:unknown[]){
    calls.push(sql);assert.deepEqual(params,[centerId]);
    return sql.includes('service_centers')?{id:centerId}:row();
  }} as unknown as Queryable;
  const request={centerId,bookingId:otherId,version:1,catalogRevision:'1',lines:[{itemId,itemRevision:'1',quantityMilli:1000}]};
  const snapshot=await lockedStoServiceCatalog(q,request);
  assert.equal(buildStoCatalogQuote(snapshot,request).totals.total,12000);
  assert.match(calls[0],/for share/);assert.match(calls[1],/order by version desc/);
  await assert.rejects(lockedStoServiceCatalog(q,{...request,catalogRevision:'2'}),{status:409});
});
test('historical quote remains immutable after catalog repricing',()=>{
  const r1=row(),q1=decodeStoServiceCatalog(r1,centerId);
  const request={centerId,bookingId:otherId,version:1,catalogRevision:'1',lines:[{itemId,itemRevision:'1',quantityMilli:1000}]};
  const prior=buildStoCatalogQuote(q1,request);
  const q2=decodeStoServiceCatalog(row(2,nextStoCatalogItems(q1.items,[{...item,grossUnitKopecks:16000},other],2)),centerId);
  assert.throws(()=>buildStoCatalogQuote(q2,request));
  const fresh=buildStoCatalogQuote(q2,{...request,version:2,catalogRevision:'2',lines:[{...request.lines[0],itemRevision:'2'}]});
  assert.equal(prior.totals.total,12000);assert.equal(fresh.totals.total,16000);assert.notEqual(prior.fingerprint,fresh.fingerprint);
});
test('disposable PG owner catalog append, exact replay, foreign actor and concurrent version fence',async()=>{
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg');
    await t.db.exec(await readFile(new URL('../../docs/sql/sto_service_catalog_candidate.sql',import.meta.url),'utf8'));
    const station=await t.login('+79995556677','service'),otherStation=await t.login('+79995556678','service');
    const center=ok(await t.api('PUT','/api/base',{name:'Учебная СТО',address:'Учебная улица 1'},station.token)).center;
    const user=(id:string):AuthUser=>({id,roles:['service'],phone:'',name:null,status:'active',owner_id:null});
    const owner=user(station.id),outsider=user(otherStation.id),service=new StoServiceCatalog(t.db);
    const cmd={expectedVersion:0,requestKey:'catalog-request-001',items:[item,other]};
    assert.equal((await service.current(owner,hash(station.token),center.id)).snapshot,null);
    await assert.rejects(service.replace(outsider,hash(otherStation.token),center.id,cmd),{status:403});
    const first=await service.replace(owner,hash(station.token),center.id,cmd);
    assert.deepEqual(await service.replace(owner,hash(station.token),center.id,{...cmd,items:[other,item]}),first);
    await assert.rejects(service.replace(owner,hash(station.token),center.id,{...cmd,items:[{...item,grossUnitKopecks:1},other]}),{status:409});
    const outcomes=await Promise.allSettled([13000,14000].map((grossUnitKopecks,i)=>service.replace(owner,hash(station.token),center.id,
      {expectedVersion:1,requestKey:'catalog-request-00'+(2+i),items:[{...item,grossUnitKopecks},other]})));
    assert.equal(outcomes.filter(o=>o.status==='fulfilled').length,1);
    const current=await service.current(owner,hash(station.token),center.id);
    assert.equal(current.snapshot?.revision,'2');
    assert.equal(current.snapshot?.items[1].revision,'1');
    await assert.rejects(t.db.query('update sto_service_catalog_revisions set payload=payload where center_id=$1',[center.id]));
    await assert.rejects(t.db.query('delete from sto_service_catalog_revisions where center_id=$1',[center.id]));
    await t.db.query('delete from sessions where token_hash=$1',[hash(station.token)]);
    await assert.rejects(service.current(owner,hash(station.token),center.id),{status:403});
  }finally{await t.close();}
});

test('receipt reads historical exact command without append or replay',async()=>{
  const existing=row(2,nextStoCatalogItems([],[item,other],2));
  const calls:string[]=[];
  const q={async one(sql:string,params:unknown[]){
    calls.push(sql);
    if(sql.includes('from users'))return {id:centerId};
    if(sql.includes('from service_centers'))return {owner_id:centerId};
    if(sql.includes('from sessions'))return {ok:1};
    assert.match(sql,/request_key=\$2/);assert.deepEqual(params,[centerId,existing.request_key]);return existing;
  },async query(){throw Error('receipt must not write');}} as unknown as Queryable;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){return fn(q);}} as unknown as Db;
  const user:AuthUser={id:centerId,roles:['service'],phone:'',name:null,status:'active',owner_id:null};
  const command={expectedVersion:1,requestKey:existing.request_key,items:[other,item]};
  let checks=0;
  const auth={async authorize(_q:Queryable,scope:import('../src/services/stoServiceCatalog.ts').StoCatalogReceiptScope){
    checks++;assert.equal(scope.actorId,user.id);assert.equal(scope.centerId,centerId);
    assert.equal(scope.requestKey,existing.request_key);assert.equal(scope.expectedVersion,1);return true;
  }};
  const service=new StoServiceCatalog(db);
  assert.deepEqual(await service.receipt(user,hash('token'),centerId,command,auth),
    {kind:'observed',centerId,requestKey:existing.request_key,revision:'2',fingerprint:existing.fingerprint});
  assert.equal(checks,2);assert.equal(calls.filter(s=>s.includes('sto_service_catalog_revisions')).length,1);
  assert.deepEqual(await service.receipt(user,hash('token'),centerId,{...command,items:[other,{...item,grossUnitKopecks:1}]},auth),
    {kind:'not_observed',centerId});
});
test('receipt does not disclose absent, other author, key or revision mismatch; revocation blocks',async()=>{
  const original=row();
  let selected:typeof original|null=original,lookups=0,checks=0;
  const q={async one(sql:string){
    if(sql.includes('from users'))return {id:centerId};
    if(sql.includes('from service_centers'))return {owner_id:centerId};
    if(sql.includes('from sessions'))return {ok:1};
    lookups++;return selected;
  }} as unknown as Queryable;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){return fn(q);}} as unknown as Db;
  const service=new StoServiceCatalog(db),user:AuthUser={id:centerId,roles:['service'],phone:'',name:null,status:'active',owner_id:null};
  const cmd={expectedVersion:0,requestKey:original.request_key,items:[item,other]};
  for(const candidate of [null,{...original,author_id:otherId},{...original,request_key:'different-request-01'},{...original,version:'2'}]){
    selected=candidate;
    assert.deepEqual(await service.receipt(user,hash('token'),centerId,cmd,{async authorize(){return true;}}),{kind:'not_observed',centerId});
  }
  selected=original;
  const before=lookups;
  await assert.rejects(service.receipt(user,hash('token'),centerId,cmd,{async authorize(){return false;}}),{status:403});
  assert.equal(lookups,before);
  await assert.rejects(service.receipt(user,hash('token'),centerId,cmd,{async authorize(){return ++checks===1;}}),{status:403});
  assert.equal(checks,2);
});
