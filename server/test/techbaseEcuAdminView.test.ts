import test from 'node:test';
import assert from 'node:assert/strict';
import { importRows,readIndexPreview,readIndexDetail,indexDecision,readIndexList,readIndexTransition } from '../../web/src/screens/techbaseEcuAdminView.ts';
const id='00000000-0000-4000-8000-000000000001',author='00000000-0000-4000-8000-000000000002',reviewer='00000000-0000-4000-8000-000000000003';
const digest='a'.repeat(64),row={documentId:'fixture',manufacturer:'TEST',partNumber:'SYN-001',aliases:[],revision:'A',
  sourceLocator:'Fixture page 1',rightsReference:'Fixture rights',reviewedOn:'2026-11-18',documentDigest:digest};
const state={generation:3,activeId:null},snapshot={version:1,rows:[row]},detail={...state,id,authorId:author,digest,snapshot,events:[]};
test('import requires bounded JSON array; preview rejects malformed/duplicate rows',()=>{
  assert.equal(importRows('{"rows":[]}'),null);
  assert.equal(importRows('[null]'),null);
  assert.equal(importRows('[{}]')?.length,1);
  assert.ok(readIndexPreview({...state,digest,snapshot}));
  assert.equal(readIndexPreview({...state,digest,snapshot:{version:1,rows:[row,row]}}),null);
  assert.equal(readIndexPreview({...state,digest:'fake',snapshot}),null);
});
test('decisions require independent review, exact digest and current generation',()=>{
  const d=readIndexDetail(detail,id)!;
  assert.ok(d);
  assert.equal(indexDecision(d,author,'publish','Verified source'),null);
  assert.deepEqual(indexDecision(d,reviewer,'publish','Verified source'),{id,digest,expectedGeneration:3,reason:'Verified source'});
  assert.equal(indexDecision(d,reviewer,'revoke','Verified source'),null);
  assert.equal(indexDecision({...d,rows:null},reviewer,'publish','Verified source'),null);
  assert.equal(readIndexTransition({generation:4,activeId:id},d,'publish'),true);
  assert.equal(readIndexTransition({generation:5,activeId:id},d,'publish'),false);
});
test('list cannot advertise an unpublished active row; missing next page is not fabricated',()=>{
  const item={id,author_id:author,payload_digest:digest,created_at:'2026-12-01T10:00:00Z',row_count:1,published:false};
  assert.ok(readIndexList({...state,items:[item],nextOffset:null},0));
  assert.equal(readIndexList({...state,activeId:id,items:[item],nextOffset:null},0),null);
  assert.equal(readIndexList({...state,items:[item],nextOffset:50},0),null);
});
