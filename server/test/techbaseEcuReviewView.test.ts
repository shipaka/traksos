import test from 'node:test';
import assert from 'node:assert/strict';
import {readReviewQueue,readReviewDetail,readAdminReviewStatus,reviewDecision,reviewAck} from '../../web/src/screens/techbaseEcuReviewView.ts';
const id='00000000-0000-4000-8000-000000000001',snapshotId='00000000-0000-4000-8000-000000000002',authorId='00000000-0000-4000-8000-000000000003';
const digest='a'.repeat(64),expiresAt='2026-12-02T00:00:00Z',now=Date.parse('2026-12-01T10:00:00Z');
const item={id,snapshotId,digest,expiresAt,state:'pending' as const,revision:1};
const row={documentId:'fixture',manufacturer:'TEST',partNumber:'SYN-001',aliases:[],revision:'A',sourceLocator:'Fixture page',rightsReference:'Fixture rights',reviewedOn:'2026-11-18',documentDigest:digest};
test('queue and detail cannot substitute an assignment, digest or revision',()=>{
  assert.ok(readReviewQueue({items:[item],nextOffset:null},0));
  assert.equal(readReviewQueue({items:[item,item],nextOffset:null},0),null);
  const value={...item,snapshot:{version:1,rows:[row]}};
  assert.ok(readReviewDetail(value,item));
  assert.equal(readReviewDetail({...value,digest:'b'.repeat(64)},item),null);
  assert.equal(readReviewDetail({...value,revision:2,state:'approved'},item),null);
});
test('review decision is explicit, expiry-bound and exact revision',()=>{
  const d=readReviewDetail({...item,snapshot:{version:1,rows:[row]}},item)!;
  assert.deepEqual(reviewDecision(d,'approve','Verified source',now),{id,expectedRevision:1,reason:'Verified source',digest,approve:true});
  assert.equal(reviewDecision(d,'approve','Verified source',Date.parse(expiresAt)),null);
  assert.equal(reviewAck({id,state:'approved',revision:2},d,'approve'),true);
  assert.equal(reviewAck({id,state:'approved',revision:3},d,'approve'),false);
});
test('admin status cannot enable publication before exact rights and independent approval',()=>{
  const d={id:snapshotId,authorId,digest,generation:3,activeId:null,rows:[row],events:[]};
  const x={snapshotId,digest,generation:3,activeId:null,task:null,eligibleRows:0,totalRows:1,canAssign:true,canPublish:false};
  assert.ok(readAdminReviewStatus(x,d));
  assert.equal(readAdminReviewStatus({...x,canPublish:true},d),null);
  assert.equal(readAdminReviewStatus({...x,generation:4},d),null);
});
