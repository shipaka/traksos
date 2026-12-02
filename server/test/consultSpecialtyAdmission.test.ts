import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {createConsultSpecialtyAdmission,type ConsultSpecialtyAdmissionPolicy} from '../src/services/consultSpecialtyAdmission.ts';
const actor='00000000-0000-4000-8000-000000000001',owner='00000000-0000-4000-8000-000000000002',other='00000000-0000-4000-8000-000000000003',h='a'.repeat(64),h2='b'.repeat(64);
const rule={windowSeconds:60,session:1,actor:2,global:3};
const policy:ConsultSpecialtyAdmissionPolicy={issue:rule,pending_reserve:rule,pending_read:rule,consent:rule,receipt:rule};
function fixture(){
  let employer=owner,checks=0,expire=Infinity,fail='',now=0,txs=0;
  let counters=new Map<string,{used:number;at:number}>();
  const q={async query(_sql:string,p:unknown[]){
    const ids=p[0] as string[];
    return ids.map(id=>id===actor?{id,roles:['driver'],owner_id:employer,phone:''}:{id,roles:['client'],owner_id:null,phone:''});
  },async one(sql:string,p:unknown[]=[]){
    if(sql.includes('from sessions'))return ++checks<expire?{ok:1}:null;
    if(sql.startsWith('select clock_timestamp'))return {at:String(now)};
    if(sql.startsWith('insert into public.consult_specialty_admission')){
      const [lane,scope,id,,,at,w,limit]=p as [string,string,string,unknown,unknown,string,number,number];
      if(scope===fail)throw Error('synthetic');
      const key=[lane,scope,id].join(':'),prior=counters.get(key),time=Number(at);
      if(prior&&prior.at>time)return null;
      const next=!prior||time-prior.at>=w*1000?{used:1,at:time}:{used:prior.used+1,at:prior.at};
      if(next.used>limit)return null;
      counters.set(key,next);return {used:next.used};
    }throw Error('unexpected SQL');
  }} as unknown as Queryable;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){txs++;const before=new Map(counters);try{return await fn(q);}catch(e){counters=before;throw e;}}} as Db;
  return {db,make:()=>createConsultSpecialtyAdmission(db,policy,true)!,get counters(){return counters;},get txs(){return txs;},
    move:(id:string)=>{employer=id;},expire:(n:number)=>{expire=n;},fail:(s:string)=>{fail=s;},shift:(ms:number)=>{now+=ms;}};
}
test('default off, invalid lane/policy and invalid binding never access DB',async()=>{
  const f=fixture();assert.equal(createConsultSpecialtyAdmission(f.db,policy),null);
  assert.equal(createConsultSpecialtyAdmission(f.db,{...policy,consent:{...rule,session:21}},true),null);
  assert.equal(await f.make()({actorId:actor,clientId:owner},'bad','issue'),false);
  assert.equal(await f.make()({actorId:actor,clientId:owner},h,'bad' as never),false);
  assert.equal(f.txs,0);
});
test('actor budget survives employer change; session and operation limits independent',async()=>{
  const f=fixture(),a=f.make(),p={actorId:actor,clientId:owner};
  assert.equal(await a(p,h,'issue'),true);
  assert.equal(await f.make()(p,h,'issue'),false);
  f.move(other);
  assert.equal(await a(p,h2,'issue'),false);
  assert.equal(await a({...p,clientId:other},h2,'issue'),true);
  assert.equal(await a({...p,clientId:other},'c'.repeat(64),'issue'),false);
  assert.equal(await a({...p,clientId:other},h,'receipt'),true);
  assert.equal(f.counters.get('issue:actor:'+actor)?.used,2);
});
test('session revocation and partial writes rollback all charges',async()=>{
  const p={actorId:actor,clientId:owner},f=fixture();f.expire(2);
  assert.equal(await f.make()(p,h,'issue'),false);assert.equal(f.counters.size,0);
  const g=fixture();g.fail('session');assert.equal(await g.make()(p,h,'issue'),false);assert.equal(g.counters.size,0);
});
test('clock regression denies and rollover restores only expired window',async()=>{
  const f=fixture(),a=f.make(),p={actorId:actor,clientId:owner};
  assert.equal(await a(p,h,'issue'),true);f.shift(-1);
  assert.equal(await a(p,h2,'issue'),false);f.shift(60001);
  assert.equal(await a(p,h,'issue'),true);
});
