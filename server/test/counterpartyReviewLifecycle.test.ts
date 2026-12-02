import test from 'node:test';
import assert from 'node:assert/strict';
import {CounterpartyReviewLifecycle,type CounterpartyReviewGrant} from '../../web/src/screens/counterpartyReviewLifecycle.ts';
const id='00000000-0000-4000-8000-000000000001',at='2026-12-01T10:00:00.000Z',base=Date.parse(at);
const clock=(ms=0)=>({wall:base+ms,mono:100+ms});
const grant:CounterpartyReviewGrant={allowed:true,documentId:id,sessionGeneration:'s1',grantGeneration:'g1',expiresAtMs:base+60000};
const payload={documentId:id,asOf:at,coverage:'complete',status:'matched_evidence',source:'tochka_local_invoice_journal',
  snapshotCoverage:'complete',evidenceCoverage:'complete',missingHistoricalFields:['bankDetails'],
  paymentAuthorized:false,automaticCorrection:false,fields:[{field:'inn',status:'matched',
    evidence:[{sourceId:'src',evidenceId:'ev',observedAt:at}]}]};
function setup(){const m=new CounterpartyReviewLifecycle();m.sync(grant,clock(),true);return m;}
test('manual refresh clears old result, exact request completes once',()=>{
  const m=setup();assert.equal(m.snapshot(clock())?.envelope,null);
  const a=m.begin(clock())!;assert.equal(m.snapshot(clock())?.pending,true);
  assert.equal(m.begin(clock()),null);assert.equal(m.finish(a,payload,clock(1)),true);
  assert.ok(m.snapshot(clock(1))?.envelope);assert.equal(m.finish(a,payload,clock(1)),false);
  const b=m.begin(clock(2))!;assert.notEqual(a.generation,b.generation);
  assert.equal(m.snapshot(clock(2))?.envelope,null);
});
test('revocation retires grant, late response ignored, single-flight slot not released early',()=>{
  const m=setup(),a=m.begin(clock())!;m.invalidate();
  assert.equal(a.signal.aborted,true);m.sync(grant,clock(1),true);assert.equal(m.snapshot(clock(1)),null);
  const fresh={...grant,grantGeneration:'g2'};m.sync(fresh,clock(2),true);
  assert.equal(m.snapshot(clock(2))?.busy,true);assert.equal(m.begin(clock(2)),null);
  assert.equal(m.finish(a,payload,clock(3)),false);
  assert.equal(m.snapshot(clock(3))?.busy,false);assert.ok(m.begin(clock(4)));
});
test('document selection and session change retire old grants; late failures cannot revoke new grant',()=>{
  const m=setup(),a=m.begin(clock())!;
  const newGrant={...grant,documentId:'00000000-0000-4000-8000-000000000002',sessionGeneration:'s2'};
  m.sync(newGrant,clock(1),true);assert.equal(a.signal.aborted,true);m.fail(a);
  assert.equal(m.snapshot(clock(2))?.context.documentId,newGrant.documentId);
  m.sync(grant,clock(3),true);assert.equal(m.snapshot(clock(3)),null);
});
test('offline and expiry require fresh independent generation',()=>{
  const m=setup();m.sync(grant,clock(1),false);m.sync(grant,clock(2),true);
  assert.equal(m.snapshot(clock(2)),null);
  m.sync({...grant,grantGeneration:'g2'},clock(3),true);
  assert.ok(m.snapshot(clock(3)));assert.equal(m.snapshot(clock(60000)),null);
});
test('monotonic grant expiry and display expiry do not extend with slow wall clock',()=>{
  const m=setup(),a=m.begin(clock())!;assert.equal(m.finish(a,payload,clock(1)),true);
  assert.equal(m.snapshot({wall:base+10,mono:30101})?.envelope,null);
  assert.equal(m.snapshot({wall:base+11,mono:60100}),null);
});
test('clock rollback or same-generation expiry change invalidates permanently',()=>{
  const m=setup();m.snapshot(clock(10));assert.equal(m.snapshot(clock(9)),null);
  m.sync(grant,clock(11),true);assert.equal(m.snapshot(clock(11)),null);
  const n=setup();n.sync({...grant,expiresAtMs:grant.expiresAtMs+1},clock(1),true);
  assert.equal(n.snapshot(clock(1)),null);n.sync(grant,clock(2),true);assert.equal(n.snapshot(clock(2)),null);
});
test('invalid DTO and failed transport require fresh grant, raw errors never exposed',()=>{
  const m=setup(),a=m.begin(clock())!;
  assert.equal(m.finish(a,{...payload,paymentAuthorized:true},clock(1)),false);
  m.sync(grant,clock(2),true);assert.equal(m.snapshot(clock(2)),null);
  const n=setup(),b=n.begin(clock())!;n.fail(b);assert.equal(n.snapshot(clock(1)),null);
});

test('grant first observed offline or denied cannot become valid by toggling availability',()=>{
  const m=new CounterpartyReviewLifecycle();
  m.sync(grant,clock(),false);m.sync(grant,clock(1),true);
  assert.equal(m.snapshot(clock(1)),null);
  const next={...grant,grantGeneration:'g2'};
  m.sync({...next,allowed:false},clock(2),true);m.sync(next,clock(3),true);
  assert.equal(m.snapshot(clock(3)),null);
  m.sync({...grant,grantGeneration:'g3'},clock(4),true);
  assert.ok(m.snapshot(clock(4)));
});
test('grant arriving during rollback is retired even when different from current grant',()=>{
  const m=setup();m.snapshot(clock(10));
  const next={...grant,grantGeneration:'g2'};
  m.sync(next,clock(9),true);m.sync(next,clock(11),true);
  assert.equal(m.snapshot(clock(11)),null);
});
test('transport and snapshot mutation cannot alter retained review',()=>{
  const m=setup(),a=m.begin(clock())!,input=structuredClone(payload);
  assert.equal(m.finish(a,input,clock(1)),true);
  input.fields[0]!.status='mismatch';
  const first=m.snapshot(clock(2))!.envelope!;
  const exposed=first.payload as typeof payload;
  assert.equal(exposed.fields[0]!.status,'matched');
  exposed.fields[0]!.status='mismatch';
  const second=m.snapshot(clock(3))!.envelope!.payload as typeof payload;
  assert.equal(second.fields[0]!.status,'matched');
});
