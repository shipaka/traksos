import {test} from "node:test";
import assert from "node:assert/strict";
import {decodeLtvCapability,ltvDiscoveryApplicable,ltvLeaseApplicable,
  type LtvDiscoveryFence} from "../../web/src/screens/observedLtvCapability.ts";

const start=Date.parse("2026-12-01T10:00:00Z");
const fence:LtvDiscoveryFence={requestGeneration:1,currentGeneration:1,requestToken:"token",currentToken:"token",
  requestParentEpoch:"epoch1",currentParentEpoch:"epoch1",foreground:true,online:true,
  startedMs:start,nowMs:start+1000,monotonicStart:100,monotonicNow:1100};
const dto={status:"available",scopeKey:"a".repeat(64),generation:"b".repeat(64),releaseId:"release1",
  cohortStart:"2026-10-01",cohortEnd:"2026-11-01",observedThrough:"2026-11-30",validUntilMs:start+60000};
test("bind only exact server metadata to the original request token",()=>{
  const lease=decodeLtvCapability(dto,fence);assert.ok(lease);
  assert.equal(lease.capability.sessionToken,"token");
  assert.equal(lease.capability.releaseId,"release1");
  assert.equal(lease.durationMs,59000);
  assert.equal(lease.capability.validUntilMs,start+60000);
});
test("unavailable is not a fabricated capability",()=>{
  assert.equal(decodeLtvCapability({status:"unavailable"},fence),null);
  assert.throws(()=>decodeLtvCapability({status:"unavailable",reason:"small group"},fence));
});
test("reject injected token, finance amounts and unexpected identifiers",()=>{
  for(const patch of [{sessionToken:"attacker"},{customers:100},{actorId:"other"},
    {scopeKey:"plain-scope"},{generation:"wrong"},{releaseId:""},
    {cohortEnd:"2026-09-01"},{observedThrough:"2026-12-01"},{validUntilMs:"60000"}]){
    assert.throws(()=>decodeLtvCapability({...dto,...patch},fence));
  }
});
test("local expiry never extends server validity or request-start lease",()=>{
  const shorter=decodeLtvCapability({...dto,validUntilMs:start+2500},fence);
  assert.equal(shorter?.durationMs,1500);
  const longer=decodeLtvCapability({...dto,validUntilMs:start+999999},fence);
  assert.equal(longer?.capability.validUntilMs,start+60000);
  assert.throws(()=>decodeLtvCapability({...dto,validUntilMs:start+1000},fence));
});
test("late replies blocked after logout, re-login epoch, hide or offline",()=>{
  for(const patch of [{currentGeneration:2},{currentToken:"other"},{currentToken:null},
    {currentParentEpoch:"epoch2"},{foreground:false},{online:false}]){
    const changed={...fence,...patch};
    assert.equal(ltvDiscoveryApplicable(changed),false);
    assert.throws(()=>decodeLtvCapability(dto,changed));
  }
});
test("reject delayed replies and either clock rollback",()=>{
  for(const patch of [{nowMs:start+12000},{monotonicNow:12100},{nowMs:start-1},
    {monotonicNow:99},{monotonicNow:NaN}]){
    assert.equal(ltvDiscoveryApplicable({...fence,...patch}),false);
  }
  const lease=decodeLtvCapability(dto,{...fence,monotonicNow:3100});
  assert.equal(lease?.durationMs,57000);
  assert.equal(lease?.capability.validUntilMs,start+58000);
});
test("presentation lease requires live same token, foreground and both clocks",()=>{
  const lease=decodeLtvCapability(dto,fence);assert.ok(lease);
  assert.equal(ltvLeaseApplicable(lease,"token",start+1500,1600,true,true),true);
  assert.equal(ltvLeaseApplicable(lease,"other",start+1500,1600,true,true),false);
  assert.equal(ltvLeaseApplicable(lease,"token",start+1500,1600,false,true),false);
  assert.equal(ltvLeaseApplicable(lease,"token",start+1500,1600,true,false),false);
  assert.equal(ltvLeaseApplicable(lease,"token",start+60000,1600,true,true),false);
  assert.equal(ltvLeaseApplicable(lease,"token",start+1500,60100,true,true),false);
  assert.equal(ltvLeaseApplicable(lease,"token",start+999,1600,true,true),false);
  assert.equal(ltvLeaseApplicable(lease,"token",start+1500,1099,true,true),false);
});
