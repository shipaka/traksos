import test from 'node:test';
import assert from 'node:assert/strict';
import {projectStaffActivity,type StaffActivityEvidence,type ReplyEvidence,type DecisionEvidence} from '../src/domain/ownerStaffActivity.ts';
const actorId='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
const ticketId='33333333-3333-4333-8333-333333333333';
const w={startMs:1000,endMs:10000};
const r:ReplyEvidence={ticketId,actorId,openedAt:500,replyAt:1500,firstMessageAt:1501,deadlineAt:1200,selfReply:false};
const d:DecisionEvidence={eventId:'1',caseId:ticketId,actorId:other,kind:'dispute',openedAt:200,decidedAt:2000,previous:'initial',next:'reopen',nextAt:3000};
const evidence=(replies:ReplyEvidence[]=[r],decisions:DecisionEvidence[]=[d]):StaffActivityEvidence=>({replies,decisions,repliesTruncated:false,decisionsTruncated:false});
test('actor attribution, duration and known SLA are separate from moderation and quality',()=>{
  const x=projectStaffActivity(w,evidence());
  const a=x.employees.find(b=>b.actorId===actorId)!,b=x.employees.find(b=>b.actorId===other)!;
  assert.equal(a.support.firstReplies.meanMs,1000);assert.equal(a.support.replyLate,1);
  assert.equal(b.moderation.decisionCycles.meanMs,1800);assert.equal(b.moderation.reopenedObserved,1);
  assert.equal(x.qualityScore,null);assert.equal(x.individualSlaForDisputes,null);
});
test('reopened cycle counts independently, original decision only observed reopen before cutoff',()=>{
  const x=projectStaffActivity(w,evidence([], [d,{...d,eventId:'2',actorId,previous:'reopen',openedAt:3000,decidedAt:4000,next:null,nextAt:null}]));
  assert.equal(x.sources.moderation.observedReopens,1);
  assert.equal(x.employees.find(b=>b.actorId===actorId)?.moderation.decisionCycles.meanMs,1000);
  assert.equal(x.employees.find(b=>b.actorId===actorId)?.moderation.reopenedObserved,0);
});
test('unattributed or self response and missing historical SLA do not invent metrics',()=>{
  const x=projectStaffActivity(w,evidence([{...r,actorId:null},{...r,ticketId:other,selfReply:true}], [{...d,actorId:null}]));
  assert.equal(x.employees.length,0);assert.equal(x.sources.support.unattributed,2);
  assert.equal(x.sources.moderation.unattributed,1);assert.equal(x.sources.support.coverage,'partial');
  const y=projectStaffActivity(w,evidence([{...r,deadlineAt:null}],[]));
  assert.equal(y.employees[0].support.deadlineKnown,0);
});
test('chronology, cutoff and duplicate evidence fail closed or are marked invalid',()=>{
  assert.throws(()=>projectStaffActivity(w,evidence([r,r],[])));
  assert.throws(()=>projectStaffActivity(w,evidence([],[d,d])));
  const x=projectStaffActivity(w,evidence([{...r,replyAt:w.endMs}], [{...d,previous:'decision'}]));
  assert.equal(x.sources.support.invalid,1);assert.equal(x.sources.moderation.invalid,1);
});
test('truncation remains partial, empty observations are not proof of retained history',()=>{
  const x=projectStaffActivity(w,{...evidence([],[]),repliesTruncated:true});
  assert.equal(x.sources.support.coverage,'partial');assert.equal(x.historicalRetentionConfirmed,false);
  assert.throws(()=>projectStaffActivity({startMs:0,endMs:94*86400000},evidence()));
});
