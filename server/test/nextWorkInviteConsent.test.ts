import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {NextWorkInviteConsent,NextWorkInviteConsentGate} from '../src/services/nextWorkInviteConsent.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor={performerId:id(1),sessionHash:'ab'.repeat(32)};
const scope={...actor,completedOrderId:id(2)};
const policy={enabled:true,termsVersion:'v1'};
const intent={enabled:true,expectedRevision:0,termsVersion:'v1'};
const row={enabled:true,revision:'1',terms_version:'v1'};
type Row=typeof row;
function harness(opts:{enabled?:boolean;rows?:(Row|null)[];written?:Row|null;auth?:(boolean|'pending')[];permit?:boolean;decisions?:boolean[];final?:Row|null}={}){
  const rows=[...(opts.rows??[])],auth=[...(opts.auth??[true,true,true,true,true])],decisions=[...(opts.decisions??[true,true])];
  let mutated=false;
  const calls:{sql:string;params?:unknown[]}[]=[],permits:unknown[][]=[];
  let committed=false,rolledBack=false;
  const q:Queryable={
    async query<T>(sql:string,params?:unknown[]):Promise<T[]>{calls.push({sql,params});return [];},
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      calls.push({sql,params});
      if(sql.includes('from sessions')){const a=auth.shift();return (a?{deletion_pending:a==='pending'}:null) as T|null;}
      if(/^(\s*)(insert into|update next_work_invite_consent)/i.test(sql)){mutated=true;return (opts.written===undefined?row:opts.written) as T|null;}
      if(mutated)return (opts.final===undefined?(opts.written===undefined?row:opts.written):opts.final) as T|null;
      return (rows.shift()??null) as T|null;
    }
  };
  const db:Db={...q,driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    try{const r=await fn(q);committed=true;return r;}catch(e){rolledBack=true;throw e;}
  },async exec(){throw Error('unexpected');},async close(){}};
  const p={...policy,enabled:opts.enabled??true};
  const store=new NextWorkInviteConsent(db,{async permitsChange(tx,a,i){
    assert.equal(tx,q);permits.push([a,i]);return opts.permit??(decisions.shift()===true);
  }},p);
  const gate=new NextWorkInviteConsentGate(p,{async permits(tx,s,d,o){
    assert.equal(tx,q);permits.push([s,d,o]);return opts.permit??true;
  }});
  return {store,gate,q,calls,permits,committed:()=>committed,rolledBack:()=>rolledBack,
    check:()=>gate.permits(q,scope,id(3),id(4))};
}
test('missing row or old terms never imply consent',async()=>{
  for(const rows of [[null],[{...row,terms_version:'old'}],[{...row,enabled:false}]]){
    const h=harness({rows});assert.equal(await h.check(),false);assert.equal(h.permits.length,0);
  }
});
test('explicit self-service opt-in with revision zero persists exact new state',async()=>{
  const h=harness();
  assert.deepEqual(await h.store.change(actor,intent),{kind:'saved',enabled:true,revision:1,termsVersion:'v1'});
  assert.equal(h.committed(),true);assert.deepEqual(h.permits,[[actor,intent],[actor,intent]]);
  assert.match(h.calls[0]!.sql,/pg_advisory_xact_lock/);
  const insert=h.calls.find(c=>c.sql.includes('insert into'))!;
  assert.deepEqual(insert.params,[id(1),1,'v1']);
  assert.ok(!insert.params?.includes(actor.sessionHash));
});
test('disabled rollout denies grant but permits explicit withdrawal',async()=>{
  const h=harness({enabled:false,rows:[row],written:{...row,enabled:false,revision:'2'}});
  assert.deepEqual(await h.store.change(actor,intent),{kind:'unknown'});assert.equal(h.calls.length,0);
  assert.deepEqual(await h.store.change(actor,{...intent,enabled:false,expectedRevision:1}),
    {kind:'saved',enabled:false,revision:2,termsVersion:'v1'});
});
test('stale revision or independent authority denial does not write',async()=>{
  for(const opts of [{rows:[row]},{permit:false},{auth:[false]}]){
    const h=harness(opts);const r=await h.store.change(actor,intent);
    assert.notEqual(r.kind,'saved');assert.equal(h.calls.some(c=>/insert into|update next_work_invite_consent/.test(c.sql)),false);
  }
});
test('missing write receipt or session revoked after write rolls back',async()=>{
  for(const opts of [{written:null},{auth:[true,true,false]},{written:{...row,revision:'2'}}]){
    const h=harness(opts);assert.deepEqual(await h.store.change(actor,intent),{kind:'unknown'});
    assert.equal(h.rolledBack(),true);assert.equal(h.committed(),false);
  }
});
test('T12 residual gate requires unchanged exact active consent and current session',async()=>{
  const h=harness({rows:[row,row]});assert.equal(await h.check(),true);
  assert.deepEqual(h.permits,[[scope,id(3),id(4)]]);
  for(const rows of [[row,null],[row,{...row,enabled:false}],[row,{...row,revision:'3'}]]){
    const h=harness({rows});assert.equal(await h.check(),false);
  }
  const revoked=harness({rows:[row,row],auth:[true,false]});assert.equal(await revoked.check(),false);
});
test('residual policy denial or feature disabled cannot grant hint',async()=>{
  for(const opts of [{permit:false,rows:[row,row]},{enabled:false,rows:[row,row]}]){
    const h=harness(opts);assert.equal(await h.check(),false);
  }
});

test('withdrawal preserves earlier accepted terms even when current terms changed',async()=>{
  const old={...row,terms_version:'v0'};
  const h=harness({rows:[old],written:{...old,enabled:false,revision:'2'}});
  assert.deepEqual(await h.store.change(actor,{enabled:false,expectedRevision:1,termsVersion:'v1'}),
    {kind:'saved',enabled:false,revision:2,termsVersion:'v1'});
  const write=h.calls.find(c=>c.sql.includes('update next_work_invite_consent'))!;
  assert.deepEqual(write.params,[id(1),false,2,'v0',1,true,'v0']);
  assert.match(write.sql,/and enabled=\$6 and terms_version=\$7/);
});
test('withdrawal from absent or disabled state and repeated current enable are conflicts without mutation',async()=>{
  for(const [rows,i] of [[[],{...intent,enabled:false}],[[{...row,enabled:false}],{...intent,enabled:false,expectedRevision:1}],
    [[row],{...intent,expectedRevision:1}]] as [Row[],typeof intent][]){
    const h=harness({rows});
    assert.deepEqual(await h.store.change(actor,i),{kind:'conflict'});
    assert.equal(h.calls.some(c=>/insert into|update next_work_invite_consent/.test(c.sql)),false);
  }
});
test('explicit acceptance of new terms changes only the exact old revision',async()=>{
  const old={...row,terms_version:'v0'};
  const h=harness({rows:[old],written:{...row,revision:'2'}});
  assert.deepEqual(await h.store.change(actor,{...intent,expectedRevision:1}),{kind:'saved',enabled:true,revision:2,termsVersion:'v1'});
  assert.deepEqual(h.calls.find(c=>c.sql.includes('update next_work_invite_consent'))?.params,[id(1),true,2,'v1',1,true,'v0']);
});
test('late policy denial, deletion or altered final row roll back enable',async()=>{
  for(const opts of [{decisions:[true,false]},{auth:[true,true,true,'pending' as const]},{final:{...row,revision:'3'}}]){
    const h=harness(opts);
    assert.deepEqual(await h.store.change(actor,intent),{kind:'unknown'});
    assert.equal(h.rolledBack(),true);assert.equal(h.committed(),false);
  }
});
test('pending deletion hides effective hint but still permits explicit withdrawal',async()=>{
  const h=harness({auth:['pending','pending','pending','pending','pending'],rows:[row],written:{...row,enabled:false,revision:'2'}});
  assert.deepEqual(await h.store.change(actor,{...intent,enabled:false,expectedRevision:1}),{kind:'saved',enabled:false,revision:2,termsVersion:'v1'});
  const g=harness({auth:['pending'],rows:[row,row]});assert.equal(await g.check(),false);
});
test('reserve last safe revision for withdrawal, never enable into exhausted state',async()=>{
  const h=harness();
  assert.deepEqual(await h.store.change(actor,{...intent,expectedRevision:Number.MAX_SAFE_INTEGER-1}),{kind:'unknown'});
  assert.equal(h.calls.length,0);
});
