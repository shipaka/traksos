import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectIntake,parseIntake,stageIntake } from '../src/domain/sharedDtcIntake.ts';
import type { Db,Queryable } from '../src/db/index.ts';
const r={protocol:'OEM',make:'TEST',ecu:'ABS',variant:'A',code:'001',description:'Synthetic',source:'https://example.invalid/manual',locator:'p.1',evidence:'candidate'};
const pack=(records:unknown[])=>JSON.stringify({schema:1,origin:'test-fixture',records});
test('retains leading zeros and ECU variant identity',()=>{
  const x=inspectIntake(pack([r,{...r,variant:'B'},{...r,code:'1'}]));
  assert.equal(x.uniqueIdentities,3);
  assert.equal(x.unique[0][1].code,'001');
});
test('deduplicates evidence and reports different explanations without choosing a winner',()=>{
  const x=inspectIntake(pack([r,r,{...r,description:'Different'}]));
  assert.equal(x.duplicateRows,1);
  assert.equal(x.unique.length,2);
  assert.equal(x.conflictingIdentities.length,1);
});
test('rejects invalid input and keeps upstream verification only as evidence',()=>{
  for(const row of [{...r,source:'http://example.invalid'},{...r,source:'https://a:b@example.invalid'},{...r,variant:''},{...r,protocol:'J1939',code:'524288:1'},{...r,evidence:'approved'}])
    assert.throws(()=>parseIntake(pack([row])));
  assert.equal(parseIntake(pack([{...r,evidence:'verified'}])).records[0].evidence,'verified');
  assert.equal(parseIntake(pack([{...r,protocol:'J1939',code:'000110:00'}])).records[0].code,'110:0');
});
test('candidate writes are idempotent and do not write published table',async()=>{
  const ids=new Set<string>();
  const sqls:string[]=[];
  const q={query:async(sql:string,params:unknown[]=[])=>{
    sqls.push(sql);
    if(!sql.startsWith('insert'))return [];
    const result=[];
    for(let i=0;i<params.length;i+=12){
      const id=String(params[i]);if(!ids.has(id)){ids.add(id);result.push({id});}
    }
    return result;
  }} as unknown as Queryable;
  const db={tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  assert.equal((await stageIntake(db,pack([r]))).inserted,1);
  assert.equal((await stageIntake(db,pack([r]))).alreadyPresent,1);
  assert.ok(sqls.every(sql=>!/(insert into|update|delete from) diagnostic_codes\b/i.test(sql)));
});
