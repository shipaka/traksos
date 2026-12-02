import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {NextWorkExistingInviteHint,type InviteHintPolicy} from '../src/services/nextWorkExistingInviteHint.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const sessionHash='ab'.repeat(32);
const scope={performerId:id(1),completedOrderId:id(2),sessionHash};
const row={performer_id:id(1),completed_id:id(2),dispatch_id:id(4),order_id:id(5),
  observed_ms:'1000',location_ms:'900',session_ms:'5000',completed_ms:'800',ring_ms:'2000',sent_ms:'950',
  lat:59.94,lng:30.3,target_lat:59.93,target_lng:30.32,closure:'none',service:'electric',region:'spb',zone:'spb',
  consent_revision:'1',consent_terms:'v1',consent_enabled:true};
function harness(opts:{enabled?:boolean;driver?:Db['driver'];window?:number;rows?:Array<Partial<typeof row>|null>;
  authority?:boolean[];policy?:Partial<InviteHintPolicy>;mutatePolicy?:(p:InviteHintPolicy)=>void;error?:boolean}={}){
  const rows=[...(opts.rows??[row,{...row,observed_ms:'1100'},{...row,observed_ms:'1200'}])];
  const decisions=[...(opts.authority??[true,true])];
  const calls:{sql:string;params?:unknown[]}[]=[],authCalls:unknown[][]=[];
  let transactions=0;
  const q:Queryable={
    async query<T>():Promise<T[]>{throw new Error('unexpected write or query');},
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      calls.push({sql,params});if(opts.error)throw Error('private');
      return (rows.shift()??null) as T|null;
    }
  };
  const db:Db={...q,driver:opts.driver??'pg',
    async tx<T>(fn:(q:Queryable)=>Promise<T>){transactions++;return fn(q);},
    async exec(){throw new Error('unexpected write');},async close(){}};
  const policy:InviteHintPolicy={enabled:opts.enabled??true,completionWindowMs:opts.window??60_000,
    maxLocationAgeMs:2000,maxHintLeaseMs:2000,termsVersion:'v1',...opts.policy};
  const svc=new NextWorkExistingInviteHint(db,{
    async mayShow(tx,x,d,o){assert.equal(tx,q);authCalls.push([x,d,o]);opts.mutatePolicy?.(policy);return decisions.shift()===true;}
  },policy);
  return {svc,calls,authCalls,transactions:()=>transactions};
}
test('default-off, unsupported storage and invalid scope never query',async()=>{
  for(const opts of [{enabled:false},{driver:'mini' as const},{window:0},
    {policy:{maxHintLeaseMs:0}},{policy:{maxHintLeaseMs:60001}},
    {policy:{maxLocationAgeMs:0}},{policy:{termsVersion:''}}]){
    const h=harness(opts);assert.deepEqual(await h.svc.read(scope),{kind:'hidden'});assert.equal(h.transactions(),0);
  }
  const h=harness();assert.deepEqual(await h.svc.read({...scope,sessionHash:'untrusted'}),{kind:'hidden'});
  assert.equal(h.transactions(),0);
});
test('existing invite yields only a generic bounded hint and no write',async()=>{
  const h=harness();assert.deepEqual(await h.svc.read(scope),{kind:'existing_invite',expiresAtMs:2000});
  assert.equal(h.transactions(),1);
  assert.deepEqual(h.calls.map(x=>x.params),[[id(1),id(2),null,null,sessionHash,2000,'v1',60000],
    [id(1),id(2),id(4),id(5),sessionHash,2000,'v1',60000],
    [id(1),id(2),id(4),id(5),sessionHash,2000,'v1',60000]]);
  assert.deepEqual(h.authCalls,[[scope,id(4),id(5)],[scope,id(4),id(5)]]);
  const sql=h.calls[0]!.sql;
  assert.match(sql,/d.status='ringing' and d.sent_at is not null/);
  assert.match(sql,/c.performer_id=p.user_id/);
  assert.match(sql,/o.status='searching'/);
  assert.match(sql,/p.line_status='online' and p.paused is false/);
  assert.match(sql,/performer_time_reservations/);
  assert.match(sql,/clock_timestamp\(\)/);
  assert.doesNotMatch(sql,/\b(insert|update|delete)\b/i);
});
test('missing or malformed evidence never reaches authority',async()=>{
  for(const rows of [[null],[{...row,order_id:scope.completedOrderId}],[{...row,ring_ms:'NaN'}],
    [{...row,ring_ms:'1000'}],[{...row,dispatch_id:'foreign'}]]){
    const h=harness({rows});assert.deepEqual(await h.svc.read(scope),{kind:'hidden'});assert.equal(h.authCalls.length,0);
  }
});
test('initial authority denial and final revocation both hide hint',async()=>{
  for(const authority of [[false],[true,false]]){
    const h=harness({authority});assert.deepEqual(await h.svc.read(scope),{kind:'hidden'});
    assert.equal(h.calls.length,authority.length);
  }
});
test('changed or expired invitation cannot be replaced by another',async()=>{
  for(const second of [null,{...row,dispatch_id:id(6)},{...row,order_id:id(6)},
    {...row,ring_ms:'3000'},{...row,observed_ms:'2000'},{...row,observed_ms:'999'}]){
    const h=harness({rows:[row,second]});
    assert.deepEqual(await h.svc.read(scope),{kind:'hidden'});
    assert.equal(h.authCalls.length,1);
  }
});
test('final authority may outlast expiry: missing or expired final row hides hint',async()=>{
  for(const final of [null,{...row,observed_ms:'2000'},{...row,observed_ms:'2001'}]){
    const h=harness({rows:[row,{...row,observed_ms:'1100'},final]});
    assert.deepEqual(await h.svc.read(scope),{kind:'hidden'});
    assert.equal(h.authCalls.length,2);
    assert.equal(h.calls.length,3);
  }
});
test('final reread rejects changed identity, deadline, malformed time or clock rollback',async()=>{
  for(const final of [{...row,dispatch_id:id(6)},{...row,order_id:id(6)},
    {...row,ring_ms:'3000'},{...row,ring_ms:'1900'},
    {...row,observed_ms:'1099'},{...row,observed_ms:'NaN'},{...row,ring_ms:'NaN'}]){
    const h=harness({rows:[row,{...row,observed_ms:'1100'},final]});
    assert.deepEqual(await h.svc.read(scope),{kind:'hidden'});
    assert.equal(h.authCalls.length,2);
    assert.equal(h.calls.length,3);
  }
});
test('last millisecond before exact deadline remains a bounded hint, not delivery proof',async()=>{
  const h=harness({rows:[row,{...row,observed_ms:'1100'},{...row,observed_ms:'1999'}]});
  assert.deepEqual(await h.svc.read(scope),{kind:'existing_invite',expiresAtMs:2000});
  assert.equal(h.authCalls.length,2);
  assert.equal(h.calls.length,3);
});
test('only canonical internal SHA-256 session binding may reach the database',async()=>{
  for(const sessionHash of [id(3),'a'.repeat(63),'a'.repeat(65),'A'.repeat(64),'g'.repeat(64),' '+scope.sessionHash]){
    const h=harness();
    assert.deepEqual(await h.svc.read({...scope,sessionHash}),{kind:'hidden'});
    assert.equal(h.transactions(),0);
  }
});
test('all three reads require live master session and enabled matching consent',async()=>{
  const h=harness();await h.svc.read(scope);
  assert.equal(h.calls.length,3);
  for(const call of h.calls){
    assert.match(call.sql,/join sessions t on t.user_id=u.id and t.token_hash=\$5/);
    assert.match(call.sql,/t.expires_at>clock_timestamp\(\)/);
    assert.match(call.sql,/u.admin_preview_until is null/);
    assert.match(call.sql,/consent.enabled is true and consent.terms_version=\$7/);
    assert.equal(call.params?.[4],sessionHash);
  }
});
test('session unavailable on first or later evidence read hides hint',async()=>{
  for(const rows of [[null],[row,null],[row,{...row,observed_ms:'1100'},null]]){
    const h=harness({rows});
    assert.deepEqual(await h.svc.read(scope),{kind:'hidden'});
    assert.equal(h.authCalls.length,rows.length-1);
  }
});
test('deadline is minimum of completion window, location, session, ring and presentation cap',async()=>{
  for(const [patch,policy,expected] of [
    [{session_ms:'1500'},{},1500],
    [{},{maxLocationAgeMs:600},1500],
    [{},{completionWindowMs:700},1500],
    [{ring_ms:'1500'},{},1500],
    [{},{maxHintLeaseMs:500},1500]
  ] as const){
    const r={...row,...patch};
    const h=harness({rows:[r,{...r,observed_ms:'1100'},{...r,observed_ms:'1200'}],policy});
    assert.deepEqual(await h.svc.read(scope),{kind:'existing_invite',expiresAtMs:expected});
  }
});
test('first observation caps entire request; later reads never renew the cap',async()=>{
  const h=harness({policy:{maxHintLeaseMs:200}});
  assert.deepEqual(await h.svc.read(scope),{kind:'hidden'});assert.equal(h.authCalls.length,2);
});
test('unknown, disabled or wrong-version consent is not evidence',async()=>{
  for(const patch of [{consent_revision:'0'},{consent_revision:'invalid'},{consent_terms:'old'},
    {consent_enabled:false},{consent_revision:undefined}]){
    const h=harness({rows:[{...row,...patch}]});assert.deepEqual(await h.svc.read(scope),{kind:'hidden'});
    assert.equal(h.authCalls.length,0);
  }
});
test('consent revision changes across either authority pass retire the exact read',async()=>{
  for(const rows of [[row,{...row,consent_revision:'2'}],
    [row,{...row,observed_ms:'1100'},{...row,consent_revision:'3',observed_ms:'1200'}]]){
    const h=harness({rows});assert.deepEqual(await h.svc.read(scope),{kind:'hidden'});
  }
});
test('changed coordinates, closure or session expiry cannot pass even if earliest deadline is unchanged',async()=>{
  for(const patch of [{session_ms:'5001'},{lat:59.95},{location_ms:'901'},{closure:'accepted'}]){
    const h=harness({rows:[row,{...row,observed_ms:'1100'},{...row,...patch,observed_ms:'1200'}]});
    assert.deepEqual(await h.svc.read(scope),{kind:'hidden'});
  }
});
test('live policy mutation or database failure hides evidence',async()=>{
  for(const opts of [{mutatePolicy:(p:InviteHintPolicy)=>{p.termsVersion='v2';}},{error:true}]){
    const h=harness(opts);assert.deepEqual(await h.svc.read(scope),{kind:'hidden'});
  }
});
