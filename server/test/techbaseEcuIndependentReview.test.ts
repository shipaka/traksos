import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewCanDecide,reviewCanPublish,reviewCanServe,reviewIsCurrent,type EcuReviewTask } from '../src/domain/techbaseEcuIndependentReview.ts';
const now=new Date('2026-12-01T10:00:00Z'),digest='a'.repeat(64);
const t:EcuReviewTask={id:'task',snapshot_id:'snapshot',snapshot_digest:digest,author_id:'admin',reviewer_id:'specialist',
  assigned_by:'admin',base_generation:4,qualification_ref:'fixture',expires_at:'2026-12-02T00:00:00Z',state:'pending',revision:1};
test('only assigned independent reviewer can decide exact live pending task',()=>{
  assert.equal(reviewCanDecide(t,'specialist',4,1,now),true);
  assert.equal(reviewCanDecide(t,'admin',4,1,now),false);
  assert.equal(reviewCanDecide(t,'specialist',5,1,now),false);
  assert.equal(reviewCanDecide(t,'specialist',4,2,now),false);
  assert.equal(reviewIsCurrent({...t,reviewer_id:'admin'},now),false);
});
test('sole admin may publish only independently approved exact snapshot at matching generation',()=>{
  const a={...t,state:'approved' as const,revision:2};
  assert.equal(reviewCanPublish(a,'admin','snapshot',digest,4,now),true);
  assert.equal(reviewCanPublish(a,'specialist','snapshot',digest,4,now),false);
  assert.equal(reviewCanPublish(a,'admin','snapshot','b'.repeat(64),4,now),false);
  assert.equal(reviewCanPublish(t,'admin','snapshot',digest,4,now),false);
  assert.equal(reviewCanPublish(a,'admin','snapshot',digest,5,now),false);
});
test('active read bound to publication generation, expiry and withdrawal',()=>{
  const a={...t,state:'approved' as const,revision:2};
  assert.equal(reviewCanServe(a,'snapshot',digest,5,now),true);
  assert.equal(reviewCanServe(a,'snapshot',digest,6,now),false);
  assert.equal(reviewCanServe(a,'snapshot',digest,5,new Date(t.expires_at)),false);
  assert.equal(reviewCanServe({...a,state:'withdrawn',revision:3},'snapshot',digest,5,now),false);
  assert.equal(reviewCanServe({...a,state:'rejected'},'snapshot',digest,5,now),false);
});
