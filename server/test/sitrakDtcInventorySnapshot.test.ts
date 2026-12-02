import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import { readSitrakDtcInventory, compareSitrakWithDatabase } from '../src/services/sitrakDtcInventorySnapshot.ts';
import type { ExistingStaging, ExistingCanonical } from '../src/domain/sitrakCombinedPreflight.ts';

const stage=(id:string):ExistingStaging=>({id:id.repeat(64),protocol:'J1939',make:'SITRAK',ecu:'BOSCH',variant:'UNSPECIFIED',
  code:'123:3',description:'RU: Сигнал',review_state:'pending'});
const code:ExistingCanonical={protocol:'J1939',make:'SITRAK',ecu:'["BOSCH","UNSPECIFIED"]',code:'123:3'};
function fixture(staging:ExistingStaging[]=[stage('a')],canonical:ExistingCanonical[]=[code],failure=false){
  const calls:{sql:string;params?:unknown[]}[]=[];
  let transactions=0;
  const query:Queryable['query']=async <T>(sql:string,params?:unknown[]):Promise<T[]>=>{
    calls.push({sql,params});
    if(sql.includes('from diagnostic_code_candidates'))return staging as T[];
    if(sql.includes('from diagnostic_codes')){if(failure)throw Error('read failed');return canonical as T[];}
    if(sql.startsWith('set '))return [];
    throw Error('Unexpected SQL '+sql);
  };
  const q:Queryable={query,one:async()=>{throw Error('Unexpected one');}};
  const db:Db={driver:'pg',query:async()=>{throw Error('Query outside transaction');},
    one:async()=>{throw Error('Read outside transaction');},exec:async()=>{throw Error('Write forbidden');},close:async()=>{},
    tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>{transactions++;return fn(q);}};
  return {db,calls,get transactions(){return transactions;}};
}
test('uses one genuine read-only repeatable-read transaction and existing tables',async()=>{
  const f=fixture();const r=await readSitrakDtcInventory(f.db);
  assert.equal(f.transactions,1);assert.equal(f.calls[0].sql,'set transaction isolation level repeatable read, read only');
  assert.match(f.calls[2].sql,/from diagnostic_code_candidates/);
  assert.match(f.calls[3].sql,/from diagnostic_codes/);
  assert.deepEqual(f.calls[2].params,['SITRAK',100001]);assert.deepEqual(f.calls[3].params,['SITRAK',100001]);
  assert.match(r.revision,/^sitrak-inventory-v1:[a-f0-9]{64}$/);assert.equal(r.staging.length,1);assert.equal(r.canonical.length,1);
});
test('digest is independent of database ordering but binds review state and description',async()=>{
  const a=stage('a'),b=stage('b');
  const first=await readSitrakDtcInventory(fixture([a,b]).db);
  const reverse=await readSitrakDtcInventory(fixture([b,a]).db);
  assert.equal(first.revision,reverse.revision);
  for(const changed of [{...a,review_state:'rejected' as const},{...a,description:'Other'}]){
    assert.notEqual(first.revision,(await readSitrakDtcInventory(fixture([changed,b]).db)).revision);
  }
  assert.notEqual(first.revision,(await readSitrakDtcInventory(fixture([a,b],[{...code,code:'123:4'}]).db)).revision);
});
test('does not silently use miniPg or return partial data after read errors',async()=>{
  const f=fixture();f.db.driver='mini';await assert.rejects(readSitrakDtcInventory(f.db),/PostgreSQL required/);assert.equal(f.transactions,0);
  await assert.rejects(readSitrakDtcInventory(fixture(undefined,undefined,true).db),/read failed/);
});
test('rejects invalid scope, status, duplicate keys and oversized inventories',async()=>{
  for(const f of [fixture([{...stage('a'),make:'OTHER'}]),fixture([stage('a'),stage('a')]),fixture([], [code,code]),
    fixture(Array(100001).fill(stage('a'))),fixture([],Array(100001).fill(code))]){
    await assert.rejects(readSitrakDtcInventory(f.db),/Invalid|Duplicate|exceeds bound/);
  }
});
test('empty inventory is explicitly represented and distinct from a missing snapshot',async()=>{
  const r=await readSitrakDtcInventory(fixture([],[]).db);
  assert.deepEqual(r.staging,[]);assert.deepEqual(r.canonical,[]);
  assert.match(r.revision,/^sitrak-inventory-v1:/);
});
test('invalid edition never reaches database',async()=>{
  const f=fixture();await assert.rejects(compareSitrakWithDatabase(f.db,[],{baseline:[],additional:[]}),/edition counts/);
  assert.equal(f.transactions,0);
});
