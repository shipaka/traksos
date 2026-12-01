import assert from 'node:assert/strict';
import test from 'node:test';
import { Router, HttpError } from '../src/http/router.ts';
import { registerStoNightAgreementRoutes } from '../src/http/stoNightAgreementRoutes.ts';
import { NightAgreementService, type NightAgreementTx } from '../src/services/stoNightAgreement.ts';
import { sha256 } from '../src/util.ts';

const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const center='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const token='opaque-test-bearer';
const binding={bookingId:id,centerId:center,bookingRevision:'1',scheduleRevision:'2:test'};
const now=new Date('2026-12-01T18:00:00Z');
const path='/api/bookings/'+id+'/night-agreement';
function fixture(enabled=true) {
  let reads=0;
  const tx:NightAgreementTx={
    lockAuthorizedScope:async (h,b)=>{
      reads++;
      return h===sha256(token)&&b===id ? {binding,party:'customer',canNegotiate:true,
        policy:{startMinute:1320,endMinute:360,maxDurationMinutes:480}}:null;
    },
    latest:async()=>null,append:async()=>true,
  };
  const r=new Router();
  registerStoNightAgreementRoutes(r,{enabled,service:new NightAgreementService({transaction:f=>f(tx)},()=>now)});
  const call=async(method:string,body:unknown,authorization:string|undefined='Bearer '+token)=>{
    const m=r.match(method,path);
    if(!m)throw new Error('no_route');
    return await m.route.handler({req:{headers:{authorization}},params:m.params,body}) as {
      agreement:{proposedBy:string}|null;state:string|null;
    };
  };
  return {r,call,reads:()=>reads};
}
const valid={kind:'propose',expectedRevision:0,expectedBookingRevision:'1',
  expectedScheduleRevision:'2:test',startLocal:'2026-12-01T23:00',
  endLocal:'2026-12-02T03:00',expiresMs:Date.parse('2026-12-01T19:30:00Z')};

test('night routes are absent when feature is disabled',()=>{
  const {r}=fixture(false);
  assert.equal(r.match('GET',path),null);
  assert.equal(r.match('POST',path),null);
});

test('rejects forged actor, scope and unknown fields before store access',async()=>{
  const f=fixture();
  for(const payload of [{...valid,party:'station'},{...valid,bookingId:center},
    {...valid,expectedRevision:-1},{...valid,expiresMs:'2026-12-01'}]) {
    await assert.rejects(f.call('POST',payload),(e:unknown)=>e instanceof HttpError&&e.status===400);
  }
  assert.equal(f.reads(),0);
});

test('bearer is hashed and checked by live scoped store; stale binding maps to conflict',async()=>{
  const f=fixture();
  await assert.rejects(f.call('GET',null,'Bearer wrong'),(e:unknown)=>e instanceof HttpError&&e.status===404);
  await assert.rejects(f.call('GET',null,''),(e:unknown)=>e instanceof HttpError&&e.status===401);
  assert.equal((await f.call('GET',null)).agreement,null);
  await assert.rejects(f.call('POST',{...valid,expectedBookingRevision:'2'}),
    (e:unknown)=>e instanceof HttpError&&e.status===409);
  const a=await f.call('POST',valid);
  assert.equal(a.state,'pending');
  assert.equal(a.agreement?.proposedBy,'customer');
});
