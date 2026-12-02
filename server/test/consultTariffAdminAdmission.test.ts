import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {createConsultTariffAdminAdmission,type ConsultTariffAdminAdmissionPolicy} from '../src/services/consultTariffAdminAdmission.ts';
const actorId='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',sessionHash='a'.repeat(64);
const b={actorId,sessionHash},second={actorId,sessionHash:'b'.repeat(64)},third={actorId:other,sessionHash:'c'.repeat(64)};
const policy:ConsultTariffAdminAdmissionPolicy={review:{windowSeconds:60,session:1,actor:2,global:3},
  confirmation:{windowSeconds:900,session:1,actor:2,global:3},decision:{windowSeconds:60,session:1,actor:2,global:3}};
function fixture(){
  let now=Date.parse('2026-12-01T00:00:00Z'),active=true,checks=0,expireAt=Infinity,failScope='',txs=0;
  let rows=new Map<string,{start:number;used:number}>();
  const calls:string[]=[];
  const q={async one(sql:string,p:unknown[]=[]){
    if(sql.includes('from users'))return active?{id:p[0]}:null;
    if(sql.includes('from sessions'))return ++checks<expireAt?{ok:1}:null;
    if(sql.startsWith('select clock_timestamp'))return {at:new Date(now).toISOString()};
    if(sql.startsWith('insert into consult_tariff_admin_admission')){
      const [lane,scope,identity,_actor,_session,at,window,limit]=p as [string,string,string,string|null,string|null,string,number,number];
      calls.push(scope);
      if(failScope===scope)throw new Error('synthetic DB failure');
      const key=[lane,scope,identity].join(':'),prev=rows.get(key),time=Date.parse(at);
      if(prev&&prev.start>time)return null;
      const next=!prev||prev.start<=time-window*1000?{start:time,used:1}:{start:prev.start,used:prev.used+1};
      if(next.used>limit)return null;
      rows.set(key,next);return {used:next.used};
    }
    throw new Error('unexpected SQL '+sql);
  }} as unknown as Queryable;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){txs++;const before=new Map(rows);try{return await fn(q);}catch(e){rows=before;throw e;}}} as Db;
  const make=()=>createConsultTariffAdminAdmission(db,[actorId,other],policy,true)!;
  return {db,make,calls,get rows(){return rows;},get txs(){return txs;},shift:(ms:number)=>{now+=ms;},deny:()=>{active=false;},expire:(n:number)=>{expireAt=n;},fail:(s:string)=>{failScope=s;}};
}
test('default-off, invalid scope, unsupported lane and unsafe policy fail closed',async()=>{
  const f=fixture();
  assert.equal(createConsultTariffAdminAdmission(f.db,[actorId],policy),null);
  assert.equal(createConsultTariffAdminAdmission(f.db,[actorId],{...policy,confirmation:{...policy.confirmation,windowSeconds:60}},true),null);
  assert.equal(createConsultTariffAdminAdmission(f.db,[actorId],{...policy,review:{...policy.review,session:4}},true),null);
  assert.equal(await f.make()({...b,sessionHash:'bad'},'review'),false);
  assert.equal(await f.make()(b,'other' as never),false);assert.equal(f.txs,0);
});
test('successful reservation charges global, actor and session in stable order',async()=>{
  const f=fixture();assert.equal(await f.make()(b,'review'),true);
  assert.deepEqual(f.calls,['global','actor','session']);assert.equal(f.rows.size,3);
  assert.ok([...f.rows.values()].every(r=>r.used===1));
});
test('session denial rolls back earlier counters; replicas and sessions share actor/global ceilings',async()=>{
  const f=fixture(),a=f.make(),replica=f.make();
  assert.equal(await a(b,'review'),true);
  assert.equal(await replica(b,'review'),false);
  assert.equal(f.rows.get('review:global:*')?.used,1);
  assert.equal(await replica(second,'review'),true);
  assert.equal(await a({...b,sessionHash:'d'.repeat(64)},'review'),false);
  assert.equal(f.rows.get('review:global:*')?.used,2);
  assert.equal(await a(third,'review'),true);
  assert.equal(await replica({...third,sessionHash:'e'.repeat(64)},'review'),false);
  assert.equal(f.rows.get('review:global:*')?.used,3);
});
test('independent lanes and database-clock window rollover',async()=>{
  const f=fixture(),a=f.make();assert.equal(await a(b,'review'),true);
  assert.equal(await a(b,'confirmation'),true);assert.equal(await a(b,'decision'),true);
  f.shift(60000);assert.equal(await a(b,'review'),true);assert.equal(await a(b,'confirmation'),false);
  f.shift(840000);assert.equal(await a(b,'confirmation'),true);
});
test('backward clock, DB error and revoked session deny without partial charges',async()=>{
  const f=fixture(),a=f.make();assert.equal(await a(b,'review'),true);f.shift(-1000);
  assert.equal(await a(second,'review'),false);assert.equal(f.rows.get('review:global:*')?.used,1);
  const g=fixture();g.fail('session');assert.equal(await g.make()(b,'review'),false);assert.equal(g.rows.size,0);
  const h=fixture();h.expire(2);assert.equal(await h.make()(b,'review'),false);assert.equal(h.rows.size,0);
  const j=fixture();j.deny();assert.equal(await j.make()(b,'review'),false);assert.equal(j.rows.size,0);
});
test('policy is copied; later caller mutations cannot widen the reserved limit',async()=>{
  const f=fixture(),mutable={...policy,review:{...policy.review}},a=createConsultTariffAdminAdmission(f.db,[actorId],mutable,true)!;
  mutable.review.session=2;assert.equal(await a(b,'review'),true);assert.equal(await a(b,'review'),false);
});
