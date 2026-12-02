import test from 'node:test';
import assert from 'node:assert/strict';
import {AdminAuditSignalLifecycle,type AuditOwnerGrant} from '../../web/src/screens/adminAuditSignalLifecycle.ts';
const grant:AuditOwnerGrant={serial:1,ownerCapability:'owner-local',sessionGeneration:'session',fromMs:100,toMs:200,verifiedAtMs:10,expiresAtMs:1000};
const payload=()=>({status:'available',coverage:'mapped_actions_only',fromMs:100,toMs:200,counts:{
  role_change:{warning:1,critical:0},financial_adjustment:{warning:0,critical:0},sensitive_settings:{warning:0,critical:0}},unattributedEvents:0});
function fixture(){const c=new AdminAuditSignalLifecycle();c.environment(true,true,10);assert.equal(c.authorize(grant,10),true);return c;}
test('one shot reads carry the exact captured scope and deadline',()=>{
  const c=fixture(),t=c.start(20)!;
  assert.equal(c.complete(t,payload(),30),true);
  assert.deepEqual(c.snapshot(30).envelope?.payload,payload());
  assert.equal(c.snapshot(30).deadlineMs,1000);
  assert.equal(c.complete(t,payload(),31),false);
  assert.ok(c.snapshot(31).envelope);
});
test('new read supersedes old callback without overwriting newer results',()=>{
  const c=fixture(),old=c.start(20)!,next=c.start(21)!;
  assert.equal(c.complete(next,payload(),30),true);
  assert.equal(c.complete(old,{status:'not_available'},31),false);
  c.fail(old,32);assert.ok(c.snapshot(32).envelope);
});
test('forged ticket with identical fields cannot consume live request',()=>{
  const c=fixture(),t=c.start(20)!;
  assert.equal(c.complete({...t},payload(),21),false);
  assert.equal(c.complete(t,payload(),22),true);
});
test('background and offline clear context, require fresh serial on return',()=>{
  for(const [foreground,connected] of [[false,true],[true,false]]){
    const c=fixture(),t=c.start(20)!;
    c.environment(foreground,connected,21);c.environment(true,true,22);
    assert.equal(c.complete(t,payload(),23),false);
    assert.equal(c.authorize(grant,24),false);
    assert.equal(c.start(25),null);
    assert.equal(c.authorize({...grant,serial:2,verifiedAtMs:26},26),true);
    assert.ok(c.start(27));
  }
});
test('logout or explicit authority revocation drops response and grant',()=>{
  const c=fixture(),t=c.start(20)!;
  c.invalidate();assert.equal(c.complete(t,payload(),21),false);
  assert.deepEqual(c.snapshot(22),{current:null,envelope:null,deadlineMs:null});
  assert.equal(c.authorize(grant,23),false);
});
test('exact expiry and clock rollback fail closed',()=>{
  const c=fixture(),t=c.start(20)!;assert.equal(c.complete(t,payload(),21),true);
  assert.equal(c.snapshot(1000).current,null);
  assert.equal(c.authorize({...grant,serial:2,verifiedAtMs:1001,expiresAtMs:2000},1001),true);
  assert.equal(c.snapshot(999).current,null);
  assert.equal(c.start(1002),null);
});
test('wrong window, extra private data and transport failure stay unavailable',()=>{
  const c=fixture();
  assert.equal(c.complete(c.start(20)!,{...payload(),fromMs:0},21),false);
  assert.equal(c.complete(c.start(22)!,{...payload(),actorId:'private'},23),false);
  const t=c.start(24)!;c.fail(t,25);assert.equal(c.complete(t,payload(),26),false);
  assert.equal(c.snapshot(26).envelope,null);
});
test('input and returned snapshot mutations do not alter retained counts',()=>{
  const c=fixture(),p=payload();
  assert.equal(c.complete(c.start(20)!,p,21),true);
  p.counts.role_change.warning=99;
  const exposed=c.snapshot(22);(exposed.envelope!.payload as ReturnType<typeof payload>).counts.role_change.warning=88;
  assert.deepEqual(c.snapshot(23).envelope?.payload,payload());
});
test('future, expired, overlong and stale grants are rejected',()=>{
  for(const g of [{...grant,verifiedAtMs:11},{...grant,expiresAtMs:10},{...grant,expiresAtMs:30011}]){
    const c=new AdminAuditSignalLifecycle();c.environment(true,true,10);assert.equal(c.authorize(g,10),false);
  }
  const c=fixture();assert.equal(c.authorize(grant,11),false);
  assert.equal(c.snapshot(11).current,null);
});
