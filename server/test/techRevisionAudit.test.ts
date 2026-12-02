import assert from 'node:assert/strict';
import test from 'node:test';
import {projectTechRevisions,type TechRevisionEvent} from '../src/domain/techRevisionAudit.ts';
type Submit=Extract<TechRevisionEvent,{kind:'submit'}>;
type Payload<T=TechRevisionEvent>=T extends TechRevisionEvent?Omit<T,'documentId'|'eventId'|'sequence'|'atMs'>:never;
const doc='haldex-gen3';
const time=Date.parse('2026-12-01T10:00:00Z');
const initial:Payload<Submit>={kind:'submit',revisionId:'r1',actorId:'editor',predecessorId:null,
  change:'initial',sourceRef:'oem-manual',sourceEdition:'edition 1',sourceReviewedOn:'2026-11-30',
  metadataDigest:'a'.repeat(64),rightsMode:'link_only',rightsEvidenceRef:'rights-1',
  severity:'technical',summary:'Initial source reference'};
function review(revisionId:string,reviewType:'technical'|'rights',actorId=reviewType+'-reviewer',decision:'approve'|'reject'='approve'):Payload{
  return {kind:'review',revisionId,reviewType,actorId,decision,evidenceRef:reviewType+'-evidence'};
}
const publish=(revisionId:string):Payload=>({kind:'publish',revisionId,actorId:'publisher'});
const first:Payload[]=[initial,review('r1','technical'),review('r1','rights'),publish('r1')];
const correction:Payload<Submit>={...initial,revisionId:'r2',predecessorId:'r1',change:'correction',
  sourceEdition:'edition 2',metadataDigest:'b'.repeat(64),severity:'safety_critical',summary:'Updated applicability'};
const withdrawal:Payload={kind:'withdraw',revisionId:'r1',actorId:'publisher',severity:'safety_critical',summary:'Source withdrawn',evidenceRef:'withdrawal-proof'};
function events(...rows:Payload[]):TechRevisionEvent[]{
  return rows.map((r,i)=>({...r,documentId:doc,eventId:'e'+(i+1),sequence:i+1,atMs:time+i}));
}
const run=(...rows:Payload[])=>projectTechRevisions(doc,events(...rows));

test('independent technical and rights approvals gate initial publication',()=>{
  const pending=run(initial,review('r1','technical'));
  assert.ok(pending.ok);
  assert.equal(pending.currentRevisionId,null);
  assert.equal(pending.history[0]?.state,'pending');
  assert.equal(run(initial,review('r1','technical'),publish('r1')).ok,false);
  const ready=run(...first);
  assert.ok(ready.ok);
  assert.equal(ready.currentRevisionId,'r1');
  assert.equal(ready.history[0]?.state,'published');
  assert.equal(ready.notices.length,0);
});
test('correction preserves old metadata and creates a notice tied to the publication event',()=>{
  const r=run(...first,correction,review('r2','technical'),review('r2','rights'),publish('r2'));
  assert.ok(r.ok);
  assert.equal(r.currentRevisionId,'r2');
  assert.equal(r.history[0]?.submission.metadataDigest,initial.metadataDigest);
  assert.equal(r.history[0]?.state,'superseded');
  assert.deepEqual(r.notices,[{documentId:doc,eventId:'e8',revisionId:'r2',previousRevisionId:'r1',
    kind:'correction',severity:'safety_critical',summary:'Updated applicability'}]);
});
test('same reviewer and author cannot certify a revision; rejection is terminal',()=>{
  assert.equal(run(initial,review('r1','technical','editor')).ok,false);
  assert.equal(run(initial,review('r1','technical','same'),review('r1','rights','same')).ok,false);
  const rejected=run(initial,review('r1','rights','lawyer','reject'));
  assert.ok(rejected.ok);
  assert.equal(rejected.history[0]?.state,'rejected');
  assert.equal(run(initial,review('r1','rights','lawyer','reject'),review('r1','technical')).ok,false);
});
test('withdrawal removes current revision without implicit rollback; restoration requires fresh approval',()=>{
  const withdrawn=run(...first,withdrawal);
  assert.ok(withdrawn.ok);
  assert.equal(withdrawn.currentRevisionId,null);
  assert.equal(withdrawn.lastPublishedRevisionId,'r1');
  assert.equal(withdrawn.history[0]?.state,'withdrawn');
  assert.equal(withdrawn.notices[0]?.kind,'withdrawal');
  assert.equal(run(...first,withdrawal,correction).ok,false);
  const restore:Payload<Submit>={...correction,change:'restoration'};
  const r=run(...first,withdrawal,restore,review('r2','technical'),review('r2','rights'),publish('r2'));
  assert.ok(r.ok);
  assert.equal(r.currentRevisionId,'r2');
  assert.equal(r.history[0]?.state,'withdrawn');
  assert.equal(r.notices[1]?.kind,'restoration');
});
test('stale approved proposals cannot replace newer publication or silently undo withdrawal',()=>{
  const alternative:Payload<Submit>={...correction,revisionId:'r3',metadataDigest:'c'.repeat(64)};
  assert.equal(run(...first,correction,alternative,review('r2','technical'),review('r2','rights'),
    review('r3','technical'),review('r3','rights'),publish('r2'),publish('r3')).ok,false);
  assert.equal(run(...first,correction,review('r2','technical'),review('r2','rights'),withdrawal,publish('r2')).ok,false);
});
test('invalid metadata, cross-document history, duplicates and gaps fail closed',()=>{
  for(const s of [{...initial,sourceReviewedOn:'2026-02-30'},{...initial,sourceReviewedOn:'2026-12-02'},
    {...initial,metadataDigest:'not-a-digest'},{...initial,rightsEvidenceRef:''}]){
    assert.equal(run(s).ok,false);
  }
  const stream=events(...first);
  assert.equal(projectTechRevisions(doc,[stream[0]!,{...stream[1]!,documentId:'other'}]).ok,false);
  assert.equal(projectTechRevisions(doc,[stream[0]!,{...stream[1]!,eventId:'e1'}]).ok,false);
  assert.equal(projectTechRevisions(doc,[stream[0]!,stream[2]!]).ok,false);
  assert.equal(projectTechRevisions(doc,[stream[0]!,{...stream[1]!,atMs:time-1}]).ok,false);
});
