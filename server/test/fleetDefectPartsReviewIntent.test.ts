import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash,randomUUID} from 'node:crypto';
import type {Queryable} from '../src/db/index.ts';
import {HttpError} from '../src/http/router.ts';
import {FleetDefectPartsReviewIntent} from '../src/services/fleetDefectPartsReviewIntent.ts';
const denied=(e:unknown)=>e instanceof HttpError&&e.status===403;
function fixture(){
  const s={actorId:randomUUID(),ownerId:randomUUID(),organizationId:randomUUID(),vehicleId:randomUUID(),
    membershipId:randomUUID(),vehicleScopeId:randomUUID(),sheetId:randomUUID(),revision:2,canPlan:true as const};
  const bearer='a'.repeat(43),h=createHash('sha256').update(bearer).digest('hex');
  const selection={lineId:'l1',defectId:'d1',catalogPartId:'p1',article:'01',quantity:2};
  const request={requestId:randomUUID(),previousId:null,selection,action:'review' as const};
  const review={...selection,ownerId:s.ownerId,vehicleId:s.vehicleId,sheetId:s.sheetId,revision:2,
    compatibility:'compatible' as const,compatibilityEvidenceId:'e1',mechanicConfirmation:{actorId:s.actorId,evidenceId:'m1'}};
  const state={allowed:true,valid:true,expired:false,lateExpiry:false,used:false,version:'v1',approve:true,reads:0,issueReads:0,inserts:0};
  let stored:unknown[]|undefined;
  const q={async one(sql:string,p:unknown[]){
    if(sql.includes('insert into')){
      assert.match(sql,/approval,created_at,expires_at/);
      assert.match(sql,/stamp.at,stamp.at\+interval '5 minutes'/);
      assert.match(sql,/on conflict \(organization_id,owner_id,vehicle_id,sheet_id,revision,actor_id,request_id\)/);
      if(stored)return null;
      stored=structuredClone(p);state.inserts++;return {id:p[0]};
    }
    assert.ok(stored);
    if(sql.includes('i.organization_id=$1')){
      state.issueReads++;assert.deepEqual(p,stored.slice(1,11));
      return state.expired||state.used?null:{id:stored[0],command_hash:stored[11],action:stored[12],approval:stored[13]};
    }
    state.reads++;
    if(sql.includes('not exists')){
      assert.deepEqual(p,stored.slice(0,11));
      return state.expired||state.used?null:{id:stored[0],command_hash:stored[11],action:stored[12],approval:stored[13]};
    }
    assert.match(sql,/expires_at>clock_timestamp/);return state.lateExpiry?null:{id:stored[0]};
  }} as unknown as Queryable;
  const service=new FleetDefectPartsReviewIntent({
    async authorize(_q,_s,hash){return state.allowed&&hash===h;},
    async approve(_q,_s,_h,c){return state.approve?{approved:true,version:state.version,review:c.action==='withdraw'?null:review}:null;},
    async revalidate(){return state.valid;},
  });
  async function issue(action:'review'|'withdraw'='review'){
    const v=await service.issue(q,s,h,{...request,action});
    return {intentId:v.intentId,requestId:request.requestId,previousId:null,selection};
  }
  return {s,bearer,h,request,review,state,q,service,issue,policy:service.evidence(s,bearer)};
}
test('O trusted issue and resolve return exact approved review',async()=>{
  const f=fixture(),c=await f.issue();assert.deepEqual(await f.policy.resolve(f.q,f.s,c),{approved:true,review:f.review});
});
test('O expired, consumed and late expiry cannot resolve',async()=>{
  for(const k of ['expired','used','lateExpiry'] as const){const f=fixture(),c=await f.issue();f.state[k]=true;
    await assert.rejects(f.policy.resolve(f.q,f.s,c),denied);}
});
test('O quantity and previous event cannot be substituted',async()=>{
  const f=fixture(),c=await f.issue();await assert.rejects(f.policy.resolve(f.q,f.s,{...c,selection:{...c.selection,quantity:3}}),denied);
  await assert.rejects(f.policy.resolve(f.q,f.s,{...c,previousId:randomUUID()}),denied);
});
test('O session and exact membership scope cannot be substituted',async()=>{
  const f=fixture(),c=await f.issue();
  await assert.rejects(f.service.evidence(f.s,'b'.repeat(43)).resolve(f.q,f.s,c),denied);
  await assert.rejects(f.policy.resolve(f.q,{...f.s,membershipId:randomUUID()},c),denied);
  assert.equal(f.state.reads,0);
});
test('O changed authoritative version or revoked proof is denied',async()=>{
  const f=fixture(),c=await f.issue();f.state.version='v2';await assert.rejects(f.policy.resolve(f.q,f.s,c),denied);
  f.state.version='v1';f.state.valid=false;await assert.rejects(f.policy.resolve(f.q,f.s,c),denied);
});
test('O only explicit trusted withdrawal returns null',async()=>{
  const f=fixture(),c=await f.issue('withdraw');assert.deepEqual(await f.policy.resolve(f.q,f.s,c),{approved:true,review:null});
  f.state.approve=false;await assert.rejects(f.policy.resolve(f.q,f.s,c),denied);
});
test('O no issuance from unauthorized, unverified or forged approval',async()=>{
  const f=fixture();f.state.allowed=false;await assert.rejects(f.issue(),denied);
  f.state.allowed=true;f.state.valid=false;await assert.rejects(f.issue(),denied);
  f.state.valid=true;f.review.vehicleId=randomUUID();await assert.rejects(f.issue(),denied);
  await assert.rejects(f.service.issue(f.q,f.s,f.h,{...f.request,review:f.review}));
});

const conflict=(e:unknown)=>e instanceof HttpError&&e.status===409;
test('Q identical issue retry returns original intent without second write or expiry renewal',async()=>{
  const f=fixture(),a=await f.issue(),b=await f.issue();
  assert.deepEqual(b,a);assert.equal(f.state.inserts,1);assert.equal(f.state.issueReads,2);
});
test('Q expired or consumed request cannot be replaced by retry',async()=>{
  for(const key of ['expired','used'] as const){
    const f=fixture();await f.issue();f.state[key]=true;
    await assert.rejects(f.issue(),conflict);assert.equal(f.state.inserts,1);
  }
});
test('Q changed action or approval version cannot reuse request',async()=>{
  const f=fixture();await f.issue();
  await assert.rejects(f.issue('withdraw'),conflict);
  f.state.version='v2';await assert.rejects(f.issue(),conflict);
  assert.equal(f.state.inserts,1);
});
test('Q changed predecessor cannot reuse request',async()=>{
  const f=fixture();await f.issue();
  await assert.rejects(f.service.issue(f.q,f.s,f.h,{...f.request,previousId:randomUUID()}),conflict);
  assert.equal(f.state.inserts,1);
});
test('Q revoked permission never discloses prior intent',async()=>{
  const f=fixture();await f.issue();f.state.allowed=false;
  await assert.rejects(f.issue(),denied);assert.equal(f.state.inserts,1);
});
