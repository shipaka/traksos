import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {NextWorkExistingInviteHint} from '../src/services/nextWorkExistingInviteHint.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const sessionHash='ab'.repeat(32);
const scope={performerId:id(1),completedOrderId:id(2),sessionHash};
const row={dispatch_id:id(4),order_id:id(5),observed_ms:'1000',expires_ms:'2000'};
function harness(opts:{enabled?:boolean;driver?:Db['driver'];window?:number;rows?:Array<typeof row|null>;authority?:boolean[]}={}){
  const rows=[...(opts.rows??[row,{...row,observed_ms:'1100'},{...row,observed_ms:'1200'}])];
  const decisions=[...(opts.authority??[true,true])];
  const calls:{sql:string;params?:unknown[]}[]=[];
  const authCalls:unknown[][]=[];
  let transactions=0;
  const q:Queryable={
    async query<T>():Promise<T[]>{throw new Error('unexpected write or query');},
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      calls.push({sql,params});return (rows.shift()??null) as T|null;
    }
  };
  const db:Db={...q,driver:opts.driver??'pg',
    async tx<T>(fn:(q:Queryable)=>Promise<T>){transactions++;return fn(q);},
    async exec(){throw new Error('unexpected write');},async close(){}};
  const svc=new NextWorkExistingInviteHint(db,{
    async mayShow(tx,x,d,o){assert.equal(tx,q);authCalls.push([x,d,o]);return decisions.shift()===true;}
  },{enabled:opts.enabled??true,completionWindowMs:opts.window??60_000});
  return {svc,calls,authCalls,transactions:()=>transactions};
}
test('default-off, unsupported storage and invalid scope never query',async()=>{
  for(const opts of [{enabled:false},{driver:'mini' as const},{window:0}]){
    const h=harness(opts);assert.deepEqual(await h.svc.read(scope),{kind:'hidden'});assert.equal(h.transactions(),0);
  }
  const h=harness();assert.deepEqual(await h.svc.read({...scope,sessionHash:'untrusted'}),{kind:'hidden'});
  assert.equal(h.transactions(),0);
});
test('existing invite yields only a generic bounded hint and no write',async()=>{
  const h=harness();assert.deepEqual(await h.svc.read(scope),{kind:'existing_invite',expiresAtMs:2000});
  assert.equal(h.transactions(),1);
  assert.deepEqual(h.calls.map(x=>x.params),[[id(1),id(2),60000,null,sessionHash],[id(1),id(2),60000,id(4),sessionHash],[id(1),id(2),60000,id(4),sessionHash]]);
  assert.deepEqual(h.authCalls,[[scope,id(4),id(5)],[scope,id(4),id(5)]]);
  const sql=h.calls[0]!.sql;
  assert.match(sql,/d.status='ringing' and d.sent_at is not null/);
  assert.match(sql,/c.performer_id=\$1/);
  assert.match(sql,/o.status='searching'/);
  assert.match(sql,/p.line_status='online' and p.paused is false/);
  assert.match(sql,/performer_time_reservations/);
  assert.match(sql,/clock_timestamp\(\)/);
  assert.doesNotMatch(sql,/\b(insert|update|delete)\b/i);
});
test('missing or malformed evidence never reaches authority',async()=>{
  for(const rows of [[null],[{...row,order_id:scope.completedOrderId}],[{...row,expires_ms:'NaN'}],
    [{...row,expires_ms:'1000'}],[{...row,dispatch_id:'foreign'}]]){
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
    {...row,expires_ms:'3000'},{...row,observed_ms:'2000'},{...row,observed_ms:'999'}]){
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
    {...row,expires_ms:'3000'},{...row,expires_ms:'1900'},
    {...row,observed_ms:'1099'},{...row,observed_ms:'NaN'},{...row,expires_ms:'NaN'}]){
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
test('all three reads require exact live master session and exclude preview accounts',async()=>{
  const h=harness();await h.svc.read(scope);
  assert.equal(h.calls.length,3);
  for(const call of h.calls){
    assert.match(call.sql,/join sessions s on s.user_id=u.id and s.token_hash=\$5/);
    assert.match(call.sql,/s.expires_at>clock_timestamp\(\) and u.status='active'/);
    assert.match(call.sql,/'master'=any\(u.roles\) and u.admin_preview_until is null/);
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
