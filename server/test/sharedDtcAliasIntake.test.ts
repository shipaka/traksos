import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectAliasIntake,stageAliasIntake } from '../src/domain/sharedDtcAliasIntake.ts';
import type { Db,Queryable } from '../src/db/index.ts';
const raw=readFileSync(new URL('../data/dtc-candidates/cummins-ik1200101.json',import.meta.url),'utf8');
test('two source faults have two OEM aliases, not four canonical faults',()=>{
  const r=inspectAliasIntake(raw);
  assert.equal(r.sourceRows,2);assert.equal(r.uniquePrimaryKeys,2);
  assert.deepEqual(r.aliases.map(([,a])=>a.code),['285','286']);
  assert.equal(r.aliasConflicts.length,0);
});
test('missing target and ambiguous competing descriptions are refused',()=>{
  const a=JSON.parse(raw);a.aliases[0].target.code='639:0';
  assert.throws(()=>inspectAliasIntake(JSON.stringify(a)),/missing or ambiguous/);
  const b=JSON.parse(raw);b.records.push({...b.records[0],description:'Synthetic conflict'});
  assert.throws(()=>inspectAliasIntake(JSON.stringify(b)),/missing or ambiguous/);
});
test('duplicate evidence is deduplicated and alias conflicts are visible',()=>{
  const a=JSON.parse(raw);a.aliases.push(a.aliases[0]);
  assert.equal(inspectAliasIntake(JSON.stringify(a)).aliases.length,2);
  a.aliases[1].code=a.aliases[0].code;
  assert.equal(inspectAliasIntake(JSON.stringify(a)).aliasConflicts.length,1);
});
test('missing primary candidate blocks staging; no public tables are written',async()=>{
  const writes:string[]=[];
  const q={one:async()=>null,query:async(sql:string)=>{writes.push(sql);return [];}} as unknown as Queryable;
  const db={tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  await assert.rejects(stageAliasIntake(db,raw),/primary candidates first/);assert.equal(writes.length,0);
});
