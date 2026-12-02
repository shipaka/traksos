import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {Queryable} from '../src/db/index.ts';
import {createIsolatedContactReadiness} from '../src/services/orderContactPilotReadiness.ts';
const source='expected trigger source';
const evidence={databaseName:'traksos_test',runId:'a'.repeat(64),guardSourceSha256:createHash('sha256').update(source).digest('hex')};
const q=(r:unknown)=>({async one(sql:string){
  assert.match(sql,/pg_is_in_recovery/);assert.match(sql,/pg_trigger/);return r;
}} as unknown as Queryable);
test('pilot readiness pins disposable identity, source and live catalog evidence',async()=>{
  const gate=createIsolatedContactReadiness(evidence);
  const good={db:evidence.databaseName,run_id:evidence.runId,source,ready:true};
  assert.equal(await gate(q(good)),true);
  for(const r of [null,{...good,ready:false},{...good,db:'production'},{...good,source:'changed'},
    {...good,run_id:'b'.repeat(64)}])assert.equal(await gate(q(r)),false);
});
test('production name and malformed evidence cannot create pilot gate',()=>{
  assert.throws(()=>createIsolatedContactReadiness({...evidence,databaseName:'traksos'}));
  assert.throws(()=>createIsolatedContactReadiness({...evidence,runId:'bad'}));
});
