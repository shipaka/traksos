import {test} from "node:test";
import assert from "node:assert/strict";
import type {Queryable} from "../src/db/index.ts";
import {LtvFinancialGrantStore} from "../src/services/ltvFinancialGrantStore.ts";

const actorId="00000000-0000-0000-0000-000000000001";
const sessionId="a".repeat(64);
const input={actorId,sessionId};
const grant={actorId,sessionId,scopeId:"financial-scope",revision:"1",action:"grant",active:true};
function fixture(row:unknown=grant){
  const calls:{sql:string;params?:unknown[]}[]=[];
  const q={async one(sql:string,params?:unknown[]){calls.push({sql,params});return row;}} as unknown as Queryable;
  return {q,calls,store:new LtvFinancialGrantStore()};
}
test("reads only the latest actor revision and binds exact session and permission",async()=>{
  const f=fixture();
  assert.deepEqual(await f.store.current(f.q,input),{actorId,sessionId,scopeId:"financial-scope",
    authorityEpoch:"grant:1",permission:"financial_analytics_ltv"});
  assert.equal(f.calls.length,1);assert.deepEqual(f.calls[0].params,[actorId]);
  assert.match(f.calls[0].sql,/where actor_id=\$1\s+order by revision desc\s+limit 1/);
  assert.match(f.calls[0].sql,/valid_until>clock_timestamp\(\)/);
  assert.match(f.calls[0].sql,/recorded_at<=clock_timestamp\(\)/);
  assert.match(f.calls[0].sql,/not exists\(select 1 from ltv_security.financial_staff_grant_bindings/);
});
test("latest revoke, expiry or missing record cannot fall back to an old grant",async()=>{
  for(const row of [null,{...grant,revision:"2",action:"revoke",sessionId:null,scopeId:null,active:false},
    {...grant,revision:"2",active:false}]){
    const f=fixture(row);assert.equal(await f.store.current(f.q,input),null);
    assert.equal(f.calls.length,1);
  }
});
test("a new grant for another session supersedes the earlier session",async()=>{
  const f=fixture({...grant,revision:"2",sessionId:"b".repeat(64)});
  assert.equal(await f.store.current(f.q,input),null);
  const next=await f.store.current(f.q,{...input,sessionId:"b".repeat(64)});
  assert.equal(next?.authorityEpoch,"grant:2");
  assert.equal(next?.sessionId,"b".repeat(64));
});
test("new revisions change the permission epoch without numerical precision loss",async()=>{
  for(const revision of ["2","9007199254740993","9223372036854775807"]){
    const f=fixture({...grant,revision});
    assert.equal((await f.store.current(f.q,input))?.authorityEpoch,"grant:"+revision);
  }
});
test("malformed rows and noncanonical revision or scope never confer rights",async()=>{
  for(const patch of [{actorId:"other"},{revision:"0"},{revision:"01"},{revision:1},
    {revision:"9223372036854775808"},{action:"unknown"},{scopeId:""},{scopeId:null},
    {active:"true"},{active:null},{sessionId:"b".repeat(64)}]){
    const f=fixture({...grant,...patch});
    assert.equal(await f.store.current(f.q,input),null);
  }
});
test("invalid actor/session input does not query database",async()=>{
  const f=fixture();
  assert.equal(await f.store.current(f.q,{actorId:"wrong",sessionId}),null);
  assert.equal(await f.store.current(f.q,{actorId,sessionId:"wrong"}),null);
  assert.equal(f.calls.length,0);
});
test("database failure is propagated, never converted into a permissive default",async()=>{
  const q={async one(){throw new Error("database unavailable");}} as unknown as Queryable;
  await assert.rejects(new LtvFinancialGrantStore().current(q,input),/database unavailable/);
});
