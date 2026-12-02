import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {AuditWindow} from '../src/services/adminAuditSnapshot.ts';
import {readAdminAuditMappedProjection as read} from '../src/services/adminAuditMappedProjection.ts';
const w:AuditWindow={fromMs:100,toMs:200,policy:{revision:'test-only',windowMs:100,thresholds:{
  role_change:{warning:1,critical:2},financial_adjustment:{warning:1,critical:2},sensitive_settings:{warning:1,critical:2}}}};
const row={id:'9007199254740993',actor_id:'00000000-0000-4000-8000-000000000001',action:'user.roles',section:'redacted',at_ms:'150'};
function fixture(rows:unknown,fail=false){
  const calls:{sql:string;params?:unknown[]}[]=[];
  const q:Queryable={async query<T>(sql:string,params?:unknown[]):Promise<T[]>{
    calls.push({sql,params});if(fail)throw Error('private');return rows as T[];
  },async one<T>():Promise<T|null>{throw Error('unexpected one');}};
  return {q,calls};
}
test('shared projection preserves exact bigint, strips other fields and uses fixed redacted query',async()=>{
  const f=fixture([{...row,data:'not returned'}]);
  assert.deepEqual(await read(f.q,w),{status:'available',rows:[{id:row.id,actorId:row.actor_id,action:'user.roles',target:'redacted',occurredAtMs:150}]});
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].params?.[4],20001);
  assert.ok(!f.calls[0].sql.includes('data'));
});
test('duplicates, bad attribution, malformed times and unknown/unredacted actions fail closed',async()=>{
  for(const rows of [[row,row],[{...row,actor_id:'bad'}],[{...row,at_ms:'0150'}],[{...row,at_ms:'200'}],
    [{...row,id:'0'}],[{...row,section:'private'}],[{...row,action:'unknown'}]]){
    assert.deepEqual(await read(fixture(rows).q,w),{status:'unavailable'});
  }
});
test('empty projection is not a completeness decision; overflow is explicit',async()=>{
  assert.deepEqual(await read(fixture([]).q,w),{status:'available',rows:[]});
  assert.deepEqual(await read(fixture(Array(20001).fill(row)).q,w),{status:'overflow'});
});
test('invalid window avoids query; malformed response and SQL error hidden',async()=>{
  const f=fixture([row]);assert.deepEqual(await read(f.q,{...w,toMs:201}),{status:'unavailable'});assert.equal(f.calls.length,0);
  assert.deepEqual(await read(fixture(null).q,w),{status:'unavailable'});
  assert.deepEqual(await read(fixture([],true).q,w),{status:'unavailable'});
});
