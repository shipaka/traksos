import test from 'node:test';
import assert from 'node:assert/strict';
import { ecuCompositionEnabled,type UnifiedEcuDependencies } from '../src/http/techbaseEcuContour.ts';
import { buildEcuSnapshot } from '../src/domain/techbaseEcuIndex.ts';
import { ecuRowDigest } from '../src/domain/techbaseEcuSourceRights.ts';
import { restrictEcuSnapshot } from '../src/domain/techbaseEcuAccess.ts';
const deps:UnifiedEcuDependencies={schemaReady:true,verifyQualification:async()=>null,allowedRows:async()=>[],admitSearch:async()=>false,verifySource:async()=>null};
test('unified contour requires all dependencies and is disabled in sandbox/non-PG',()=>{
  assert.equal(ecuCompositionEnabled(undefined,'pg',false),false);
  assert.equal(ecuCompositionEnabled(deps,'pg',true),false);
  assert.equal(ecuCompositionEnabled(deps,'mini',false),false);
  assert.equal(ecuCompositionEnabled({...deps,allowedRows:undefined} as unknown as UnifiedEcuDependencies,'pg',false),false);
  assert.equal(ecuCompositionEnabled(deps,'pg',false),true);
});
test('licence scope cannot widen access across revisions of the same document',()=>{
  const row={documentId:'haldex-gen3',manufacturer:'Haldex',partNumber:'SYN-001',aliases:[],revision:'A',
    sourceLocator:'Fixture page',rightsReference:'Fixture rights',reviewedOn:'2026-11-18'};
  const s=buildEcuSnapshot([row,{...row,revision:'B'}],'2026-12-01');
  const key=ecuRowDigest(s.rows[0]!);
  assert.equal(restrictEcuSnapshot(s,[key]).rows.length,1);
  assert.equal(restrictEcuSnapshot(s,[]).rows.length,0);
  assert.throws(()=>restrictEcuSnapshot(s,['f'.repeat(64)]));
  assert.throws(()=>restrictEcuSnapshot(s,[key,key]));
});
