import {test} from "node:test";
import assert from "node:assert/strict";
import type {Db,Queryable} from "../src/db/index.ts";
import {pinLtvReceiptLane,createRolePinnedLtvReceiptExecution,type LtvReceiptRoleConfig} from "../src/services/ltvComparisonReceiptRolePin.ts";
const cfg:LtvReceiptRoleConfig={database:"traksos",owner:"ltv_owner",app:"app_runtime",
  reader:"receipt_reader",budget:"receipt_budget",guard:"receipt_guard",
  systemIdentifier:"7654321098765432100",databaseOid:"16384",postmasterStartedUs:"1796220000123456"};
const read="select ltv_security.read_ltv_comparison_receipt($1,$2::bigint,$3,$4) as generation";
const reserve="select ltv_security.reserve_ltv_receipt_budget($1,$2::integer) as reserved";
const acquire="select ltv_security.acquire_ltv_receipt_slot($1) as slot, pg_backend_pid() as backend";
const holds="select pg_backend_pid()=$3::integer and ltv_security.holds_ltv_receipt_slot($1,$2::integer) as ok";
function fixture(){
  let valid:unknown=true,primaryMatch:unknown=true;
  const calls:{sql:string;params:unknown[]}[]=[];
  const q={
    async query<T>(sql:string,params:unknown[]=[]):Promise<T[]>{
      calls.push({sql,params});
      if(sql===read)return [{generation:"8"}] as T[];
      if(sql===reserve)return [{reserved:true}] as T[];
      if(sql===acquire)return [{slot:1,backend:42}] as T[];
      if(sql===holds)return [{ok:true}] as T[];
      if(sql.includes("pg_is_in_recovery"))return [{primary:true}] as T[];
      return [];
    },
    async one<T>(sql:string,params:unknown[]=[]):Promise<T|null>{
      calls.push({sql,params});return {ok:sql.includes("matches_ltv_receipt_primary")?primaryMatch:valid} as T;
    }
  } as Queryable;
  const db={driver:"pg",tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  return {db,q,calls,setValid:(v:unknown)=>{valid=v;},setPrimary:(v:unknown)=>{primaryMatch=v;}};
}
test("reader sets read-only before catalog reads and pins exact role twice",async()=>{
  const f=fixture(),db=pinLtvReceiptLane(f.db,"reader",cfg);
  assert.deepEqual(await db.tx(async q=>{
    await q.query("set transaction read only");
    return q.one(read,["scope","7","b8","r8"]);
  }),{generation:"8"});
  assert.equal(f.calls[0].sql,"set transaction read only");
  assert.equal(f.calls.filter(c=>c.sql==="set transaction read only").length,1);
  const pins=f.calls.filter(c=>c.sql.includes("role_state"));
  assert.equal(pins.length,2);
  assert.deepEqual(pins[0].params.slice(0,3),["traksos","receipt_reader","ltv_owner"]);
  assert.deepEqual(pins[0].params[5],["ltv_security.read_ltv_comparison_receipt(text,bigint,text,text)",
    "ltv_security.matches_ltv_receipt_primary(text,text,text)"]);
});
test("wrong identity, replica or effective privilege denial prevents callback",async()=>{
  const f=fixture(),db=pinLtvReceiptLane(f.db,"reader",cfg);let entered=0;
  for(const v of [false,null,"true",1]){
    f.setValid(v);await assert.rejects(db.tx(async()=>++entered));
  }
  assert.equal(entered,0);
});
test("lost catalog match at transaction end discards callback result",async()=>{
  const f=fixture(),db=pinLtvReceiptLane(f.db,"reader",cfg);
  await assert.rejects(db.tx(async q=>{
    const row=await q.one(read,["scope","7","b8","r8"]);f.setValid(false);return row;
  }));
});
test("wrong lane or arbitrary SQL remains blocked even if callback catches error",async()=>{
  const f=fixture(),db=pinLtvReceiptLane(f.db,"reader",cfg);
  for(const sql of [reserve,"select * from ltv_security.ltv_comparison_events","set role ltv_owner","commit"]){
    await assert.rejects(db.tx(async q=>{try{await q.query(sql);}catch{}return "ignored";}));
    assert.equal(f.calls.some(c=>c.sql===sql),false);
  }
  await assert.rejects(db.query(read,["scope","7","b8","r8"]));
  await assert.rejects(db.exec("select 1"));
});
test("query facade expires at callback completion",async()=>{
  const f=fixture(),db=pinLtvReceiptLane(f.db,"reader",cfg);let saved:Queryable|undefined;
  await db.tx(async q=>{saved=q;});
  await assert.rejects(saved!.query(read,["scope","7","b8","r8"]));
});
test("underlying callback retry cannot reexecute work",async()=>{
  const f=fixture();let calls=0;
  const retry={...f.db,tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>{
    await fn(f.q);return fn(f.q);
  }} as Db;
  await assert.rejects(pinLtvReceiptLane(retry,"budget",cfg).tx(async()=>++calls));
  assert.equal(calls,1);
});
test("distinct roles and distinct raw pools are required",()=>{
  const f=fixture(),auth={allowed:async()=>true,allowedBatch:async()=>true};
  const policy={batchLimit:1,maxInFlight:1,deadlineMs:1000};
  assert.throws(()=>pinLtvReceiptLane(f.db,"reader",{...cfg,reader:cfg.app}));
  assert.throws(()=>pinLtvReceiptLane({...f.db,driver:"mini"},"reader",cfg));
  assert.throws(()=>createRolePinnedLtvReceiptExecution({reader:f.db,budget:f.db,guard:f.db},cfg,auth,policy));
});
test("role-pinned composition uses actual three protected receipt services",async()=>{
  const r=fixture(),b=fixture(),g=fixture();
  const runner=createRolePinnedLtvReceiptExecution({reader:r.db,budget:b.db,guard:g.db},cfg,
    {allowed:async()=>true,allowedBatch:async()=>true},{batchLimit:1,maxInFlight:1,deadlineMs:1000});
  assert.deepEqual(await runner.run({scopeId:"scope",actorDigest:"a".repeat(64),authorityEpoch:"epoch1"},
    [{scopeId:"scope",expectedGeneration:"7",bundleId:"b8",reviewRef:"r8"}]),
    {status:"observed",receipts:[{status:"recorded",generation:"8"}]});
  for(const [f,role] of [[r,cfg.reader],[b,cfg.budget],[g,cfg.guard]] as const){
    assert.ok(f.calls.some(c=>c.sql.includes("role_state")&&c.params[1]===role));
  }
  assert.ok(r.calls.some(c=>c.sql===read));assert.ok(b.calls.some(c=>c.sql===reserve));
  assert.ok(g.calls.some(c=>c.sql===acquire));assert.ok(g.calls.some(c=>c.sql===holds));
});

test("each transaction pins system identifier, database OID and exact startup time twice",async()=>{
  const f=fixture(),db=pinLtvReceiptLane(f.db,"reader",cfg);
  await db.tx(async()=>true);
  const checks=f.calls.filter(c=>c.sql.includes("matches_ltv_receipt_primary")&&!c.sql.includes("role_state"));
  assert.equal(checks.length,2);
  for(const c of checks)assert.deepEqual(c.params,[cfg.systemIdentifier,cfg.databaseOid,cfg.postmasterStartedUs]);
});
test("different primary, restart or ambiguous identity reply prevents work",async()=>{
  const f=fixture(),db=pinLtvReceiptLane(f.db,"budget",cfg);let entered=0;
  for(const v of [false,null,"true",1]){
    f.setPrimary(v);await assert.rejects(db.tx(async()=>++entered));
  }
  assert.equal(entered,0);
});
test("identity mismatch before commit discards earlier result",async()=>{
  const f=fixture(),db=pinLtvReceiptLane(f.db,"reader",cfg);
  await assert.rejects(db.tx(async q=>{
    const row=await q.one(read,["scope","7","b8","r8"]);f.setPrimary(false);return row;
  }));
});
test("malformed numeric identity rejected before opening a transaction",()=>{
  const f=fixture();
  for(const invalid of [{systemIdentifier:"0"},{systemIdentifier:"9223372036854775808"},
    {databaseOid:"4294967296"},{databaseOid:"01"},{postmasterStartedUs:"1e15"},
    {postmasterStartedUs:"-1"},{systemIdentifier:"-9223372036854775809"}])
    assert.throws(()=>pinLtvReceiptLane(f.db,"reader",{...cfg,...invalid}));
  assert.equal(f.calls.length,0);
});
test("caller cannot silently rotate pinned identity after composition",async()=>{
  const f=fixture(),mutable={...cfg},db=pinLtvReceiptLane(f.db,"reader",mutable);
  mutable.postmasterStartedUs="1796220000999999";mutable.databaseOid="16385";
  await db.tx(async()=>true);
  const check=f.calls.find(c=>c.sql==="select ltv_security.matches_ltv_receipt_primary($1,$2,$3) as ok");
  assert.deepEqual(check?.params,[cfg.systemIdentifier,cfg.databaseOid,cfg.postmasterStartedUs]);
});
