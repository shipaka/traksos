import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLeaseReminderReleaseGate,type LeaseReminderReleaseApproval} from '../src/services/fleetLeaseReminderReleaseGate.ts';

const pin={deploymentRevision:'a'.repeat(40),approvalEpoch:'12345678-1234-1234-1234-123456789abc',
  database:'traksos',schema:'public',runtimeRole:'lease_runtime'};
function fixture(){
  let approval:LeaseReminderReleaseApproval|null={...pin,expiresAtMs:2000},clock=1000;
  let verdict=true,integrity=true;
  const calls:string[]=[];
  const gate=createLeaseReminderReleaseGate(pin,{current:()=>approval,verify:async(p)=>{
    calls.push('release');assert.deepEqual(p,pin);return verdict;
  }},{storage:async()=>{calls.push('storage');return true;},uniqueness:async()=>{calls.push('unique');return true;},
    grantIntegrity:async()=>{calls.push('guard');return integrity;}},()=>clock);
  return {gate,calls,set:(a:LeaseReminderReleaseApproval|null)=>{approval=a;},
    time:(v:number)=>{clock=v;},deny:()=>{verdict=false;},failIntegrity:()=>{integrity=false;}};
}
test('approval alone does not permit worker until all checks and independent attestation',async()=>{
  const f=fixture();assert.equal(f.gate.stillReady(),true);assert.equal(f.gate.allowedToRun(),false);
  assert.equal(await f.gate.preflight(),true);
  assert.deepEqual(f.calls,['storage','unique','guard','release']);
  assert.equal(f.gate.allowedToRun(),true);assert.equal(await f.gate.preflight(),false);
});
test('any local or independent refusal prevents admission',async()=>{
  const f=fixture();f.failIntegrity();assert.equal(await f.gate.preflight(),false);
  assert.deepEqual(f.calls,['storage','unique','guard']);assert.equal(f.gate.allowedToRun(),false);
  const g=fixture();g.deny();assert.equal(await g.gate.preflight(),false);assert.equal(g.gate.allowedToRun(),false);
});
test('wrong revision or missing approval denies all checks',async()=>{
  for(const approval of [null,{...pin,deploymentRevision:'b'.repeat(40),expiresAtMs:2000}]){
    const f=fixture();f.set(approval);
    assert.equal(await f.gate.preflight(),false);assert.deepEqual(f.calls,[]);
  }
});
test('observed revocation is terminal even if approval reappears',async()=>{
  const f=fixture();await f.gate.preflight();f.set(null);
  assert.equal(f.gate.allowedToRun(),false);
  f.set({...pin,expiresAtMs:2000});assert.equal(f.gate.allowedToRun(),false);
});
test('changed expiry, expiration, or clock rollback retires host',async()=>{
  for(const change of [(f:ReturnType<typeof fixture>)=>f.set({...pin,expiresAtMs:3000}),
    (f:ReturnType<typeof fixture>)=>f.time(2000),(f:ReturnType<typeof fixture>)=>f.time(999)]){
    const f=fixture();await f.gate.preflight();change(f);
    assert.equal(f.gate.allowedToRun(),false);f.time(1500);f.set({...pin,expiresAtMs:2000});
    assert.equal(f.gate.allowedToRun(),false);
  }
});
test('single flight and explicit retirement prevent further admission',async()=>{
  const f=fixture(),first=f.gate.preflight();
  assert.equal(await f.gate.preflight(),false);assert.equal(await first,true);
  f.gate.retire();assert.equal(f.gate.allowedToRun(),false);
});
