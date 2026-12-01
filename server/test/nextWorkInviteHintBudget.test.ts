import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {NextWorkInviteHintBudget,type InviteHintBudgetPolicy} from '../src/services/nextWorkInviteHintBudget.ts';
const scope={performerId:'00000000-0000-4000-8000-000000000001',sessionHash:'ab'.repeat(32)};
const policy={enabled:true,globalPerMinute:20,actorPerMinute:5,sessionPerMinute:3};
type Row={kind:string;subject:string;minute:string|number;used:number};
function harness(opts:{policy?:Partial<InviteHintBudgetPolicy>;driver?:Db['driver'];lock?:boolean;minute?:string|null;rows?:Row[];failAt?:number}={}){
  const calls:{sql:string;params?:unknown[]}[]=[];
  const committed:unknown[][]=[];
  let txs=0;
  let writes:unknown[][]=[];
  const q:Queryable={
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      calls.push({sql,params});
      if(sql.includes('pg_try_advisory'))return {ok:opts.lock??true} as T;
      return (opts.minute===null?null:{minute:opts.minute??'100'}) as T|null;
    },
    async query<T>(sql:string,params?:unknown[]):Promise<T[]>{
      calls.push({sql,params});
      if(sql.includes('select kind'))return (opts.rows??[]) as unknown as T[];
      if(sql.includes('insert into')){
        writes.push(params??[]);
        if(writes.length===opts.failAt)throw new Error('simulated rollback');
        return [];
      }
      throw new Error('unexpected');
    }
  };
  const db:Db={...q,driver:opts.driver??'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    txs++;writes=[];const result=await fn(q);committed.push(...writes);return result;
  },async exec(){throw new Error('unexpected');},async close(){}};
  return {svc:new NextWorkInviteHintBudget(db,{...policy,...opts.policy}),calls,committed,txs:()=>txs};
}
test('disabled, mini, malformed scope and unapproved invalid caps do not query',async()=>{
  for(const opts of [{policy:{enabled:false}},{driver:'mini' as const},{policy:{actorPerMinute:0}},
    {policy:{sessionPerMinute:6}},{policy:{globalPerMinute:4}}]){
    const h=harness(opts);assert.equal(await h.svc.reserve(scope),false);assert.equal(h.txs(),0);
  }
  const h=harness();assert.equal(await h.svc.reserve({...scope,sessionHash:'invalid'}),false);assert.equal(h.txs(),0);
});
test('successful admission commits global, actor and derived session counters together',async()=>{
  const h=harness();assert.equal(await h.svc.reserve(scope),true);
  assert.deepEqual(h.committed.slice(0,2),[['global','*',100,1],['actor',scope.performerId,100,1]]);
  const session=h.committed[2]!;
  assert.equal(session[0],'session');assert.match(String(session[1]),/^[0-9a-f]{64}$/);
  assert.notEqual(session[1],scope.sessionHash);assert.deepEqual(session.slice(2),[100,1]);
  assert.match(h.calls[0]!.sql,/pg_try_advisory_xact_lock/);
  assert.match(h.calls[1]!.sql,/s.token_hash=\$1 and s.user_id=\$2/);
  assert.match(h.calls[1]!.sql,/admin_preview_until is null/);
});
test('contention or no active session fails closed without writes',async()=>{
  for(const opts of [{lock:false},{minute:null}]){
    const h=harness(opts);assert.equal(await h.svc.reserve(scope),false);assert.equal(h.committed.length,0);
  }
});
test('global or actor exhausted denies all counter writes including other sessions',async()=>{
  for(const row of [{kind:'global',subject:'*',minute:'100',used:20},
    {kind:'actor',subject:scope.performerId,minute:'100',used:5}]){
    const h=harness({rows:[row]});assert.equal(await h.svc.reserve(scope),false);assert.equal(h.committed.length,0);
  }
});
test('session exhausted independently denies admission',async()=>{
  const initial=harness();await initial.svc.reserve(scope);
  const subject=String(initial.committed[2]![1]);
  const h=harness({rows:[{kind:'session',subject,minute:100,used:3}]});
  assert.equal(await h.svc.reserve(scope),false);assert.equal(h.committed.length,0);
});
test('past window resets counts, current window increments',async()=>{
  const h=harness({rows:[{kind:'global',subject:'*',minute:99,used:20},
    {kind:'actor',subject:scope.performerId,minute:100,used:2}]});
  assert.equal(await h.svc.reserve(scope),true);
  assert.deepEqual(h.committed.slice(0,2),[['global','*',100,1],['actor',scope.performerId,100,3]]);
});
test('future clock fence or malformed/duplicate rows never permit partial writes',async()=>{
  const row={kind:'global',subject:'*',minute:100,used:1};
  for(const rows of [[{...row,minute:101}],[{...row,used:0}],[row,row],[{...row,subject:'bad'}]]){
    const h=harness({rows});assert.equal(await h.svc.reserve(scope),false);assert.equal(h.committed.length,0);
  }
});
test('transaction failure denies even after earlier counter statement',async()=>{
  const h=harness({failAt:2});assert.equal(await h.svc.reserve(scope),false);assert.equal(h.committed.length,0);
});
