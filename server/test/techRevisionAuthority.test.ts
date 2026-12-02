import test from 'node:test';
import assert from 'node:assert/strict';
import type { Queryable } from '../src/db/index.ts';
import { TECHBASE_CATALOG } from '../src/domain/techbase.ts';
import type { TechRevisionEvent } from '../src/domain/techRevisionAudit.ts';
import { TechRevisionLiveAuthority, type TechCanonicalPolicy } from '../src/services/techRevisionAuthority.ts';
import { techLinkDigest } from '../src/services/techRevisionReadGate.ts';
import type { TechRevisionCommand } from '../src/services/techRevisionStore.ts';

const actor={userId:'12345678-1234-1234-1234-123456789abc',sessionId:'a'.repeat(64)};
const doc=TECHBASE_CATALOG.find(d=>d.id==='scania-driver')!;
const command:Extract<TechRevisionCommand,{kind:'submit'}>={documentId:doc.id,eventId:'e1',revisionId:'r1',expectedSequence:0,
  kind:'submit',predecessorId:null,change:'initial',sourceRef:'source-1',sourceEdition:'edition 1',
  sourceReviewedOn:doc.reviewedOn,metadataDigest:techLinkDigest(doc),rightsMode:'link_only',
  rightsEvidenceRef:'rights-1',severity:'editorial',summary:'Reviewed source'};
function fixture(overrides:Partial<TechCanonicalPolicy>={}){
  let active=true,session=true,role=['admin'],calls:string[]=[];
  const q={async one(sql:string){
    if(sql.includes('from users'))return active?{id:actor.userId,phone:'+70000000000',roles:role}:null;
    if(sql.includes('from sessions'))return session?{ok:1}:null;
    throw Error('unexpected query');
  }} as unknown as Queryable;
  const policy:TechCanonicalPolicy={
    accountAllowed:()=>true,
    canAct:async(_q,_p,_d,a)=>{calls.push(a);return true;},
    verifyCommand:async()=>{calls.push('evidence');return true;},
    verifyCurrent:async()=>true,...overrides
  };
  return {q,a:new TechRevisionLiveAuthority(policy),calls,
    revoke:()=>{session=false;},disable:()=>{active=false;},setRole:(v:string[])=>{role=v;}};
}
function input(c:TechRevisionCommand=command,mode:'preflight'|'append'|'replay'='append',history:TechRevisionEvent[]=[]){
  return {actor,command:c,mode,history,atMs:1796140800000};
}
function approvedHistory():TechRevisionEvent[]{
  const {expectedSequence,...fields}=command;
  const base={documentId:doc.id,revisionId:'r1',atMs:1796140800000};
  return [
    {...fields,atMs:base.atMs,actorId:actor.userId,sequence:1},
    {...base,kind:'review',reviewType:'technical',decision:'approve',evidenceRef:'technical-proof',
      eventId:'e2',sequence:2,actorId:'tech-reviewer'},
    {...base,kind:'review',reviewType:'rights',decision:'approve',evidenceRef:'rights-proof',
      eventId:'e3',sequence:3,actorId:'rights-reviewer'}
  ];
}
test('requires explicit current canonical policy; expired or blocked session denies',async()=>{
  assert.throws(()=>new TechRevisionLiveAuthority({} as TechCanonicalPolicy));
  const f=fixture();assert.ok(await f.a.authorize(f.q,input()));
  f.revoke();assert.equal(await f.a.authorize(f.q,input()),false);
  assert.equal(await f.a.roles(f.q,actor),null);
  const inactive=fixture();inactive.disable();
  assert.equal(await inactive.a.authorize(inactive.q,input()),false);
});
test('canonical account policy and audience restrictions cannot be bypassed',async()=>{
  const denied=fixture({accountAllowed:()=>false});
  assert.equal(await denied.a.authorize(denied.q,input()),false);
  const f=fixture();f.setRole(['insurer']);
  assert.equal(await f.a.authorize(f.q,input()),false);
  assert.deepEqual(f.calls,[]);
});
test('preflight only checks action permission, final append needs source evidence',async()=>{
  const f=fixture({verifyCommand:async()=>false});
  assert.equal(await f.a.authorize(f.q,input(command,'preflight')),true);
  assert.equal(await f.a.authorize(f.q,input()),false);
  const g=fixture({canAct:async()=>false});
  assert.equal(await g.a.authorize(g.q,input(command,'preflight')),false);
});
test('changed metadata or unapproved rights mode is rejected',async()=>{
  const f=fixture();
  assert.equal(await f.a.authorize(f.q,input({...command,metadataDigest:'f'.repeat(64)})),false);
  assert.equal(await f.a.authorize(f.q,input({...command,rightsMode:'licensed_document'})),false);
  assert.ok(!f.calls.includes('evidence'));
});
test('publication needs both independent reviews and verified evidence',async()=>{
  const f=fixture();
  const publish:TechRevisionCommand={documentId:doc.id,eventId:'e4',revisionId:'r1',expectedSequence:3,kind:'publish'};
  const h=approvedHistory();
  assert.equal(await f.a.authorize(f.q,input(publish,'append',h.slice(0,2))),false);
  assert.equal(await f.a.authorize(f.q,input(publish,'append',h)),true);
  const denied=fixture({verifyCommand:async()=>false});
  assert.equal(await denied.a.authorize(denied.q,input(publish,'append',h)),false);
});
test('revocation during evidence verification blocks append and replay',async()=>{
  const f=fixture({verifyCommand:async()=>{f.revoke();return true;}});
  assert.equal(await f.a.authorize(f.q,input()),false);
  assert.equal(await f.a.authorize(f.q,input(command,'replay',approvedHistory())),false);
});
test('withdrawal can be authorized despite obsolete link evidence',async()=>{
  const f=fixture();
  const withdrawal:TechRevisionCommand={documentId:doc.id,eventId:'e5',revisionId:'r1',
    expectedSequence:4,kind:'withdraw',severity:'safety_critical',summary:'Withdraw',evidenceRef:'withdrawal-proof'};
  const h=approvedHistory();
  // Authority does not implement transitions; the store projection rejects invalid history/withdrawal.
  assert.equal(await f.a.authorize(f.q,input(withdrawal,'append',h)),true);
  assert.ok(f.calls.includes('withdraw'));
});
