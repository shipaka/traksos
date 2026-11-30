import test from 'node:test';
import assert from 'node:assert/strict';
import { rankCandidates, type Candidate, type DispatchOrder } from '../src/domain/dispatch.ts';
import { consultDispatchMode } from '../src/domain/consultDispatch.ts';
import { specializedConsultStillEligible } from '../src/services/consultDispatchGuard.ts';
import type { Queryable } from '../src/db/index.ts';

const estimate={remoteConsultation:{specialty:'diag',revision:'v1',total:90000},callOut:90000,base:90000,
  consult:true,zoneId:'phone',km:0,roadKm:0,road:0,hour:null,night:false,group:false};
const order:DispatchOrder={service:'consult',brand:'MAN',lat:null,lng:null,group_trip:false,estimate};
const options={radiusKm:220,maxCandidates:10,cashDebtLimit:100000,now:new Date('2026-11-30T14:00:00Z')};
const base:Candidate={user_id:'master',kind:'master',specialties:['electric'],brands:{},is_priority:false,paused:false,
  line_status:'online',verification:'approved',lat:59,lng:30,rating:5,accepts_group:true,user_status:'active',
  user_roles:['master'],extras:{remoteConsultation:{revision:'p1',enabled:true,specialties:['diag']}}};
test('remote specialty is independent of road skill and requires live role',()=>{
  assert.equal(rankCandidates(order,[base],options).length,1);
  assert.equal(rankCandidates(order,[{...base,specialties:['diag'],extras:{}}],options).length,0);
  assert.equal(rankCandidates(order,[{...base,user_roles:['tow']}],options).length,0);
});
test('existing availability and exclusions are still enforced',()=>{
  for(const candidate of [{...base,paused:true},{...base,line_status:'busy'},
    {...base,user_status:'blocked'},{...base,extras:{...base.extras,vacation:true}},
    {...base,brands:{MAN:'refuse' as const}},{...base,cash_debt:100001}])
    assert.equal(rankCandidates(order,[candidate],options).length,0);
  assert.equal(rankCandidates(order,[base],{...options,exclude:new Set(['master'])}).length,0);
});
test('phone candidate does not require GPS or distance',()=>{
  const result=rankCandidates({...order,lat:60,lng:30},[{...base,lat:-30,lng:-40}],options);
  assert.equal(result.length,1);assert.equal(result[0].distanceKm,null);
});
test('malformed frozen marker fails closed, legacy unaffected',()=>{
  const invalid={...order,estimate:{...estimate,callOut:1}};
  assert.equal(consultDispatchMode(invalid.service,invalid.estimate).kind,'invalid');
  assert.equal(rankCandidates(invalid,[base],options).length,0);
  assert.equal(rankCandidates({...order,estimate:undefined},[{...base,extras:{},user_roles:undefined}],options).length,1);
});
test('transaction guard checks current preferences and blocks',async()=>{
  const scoped={...order,id:'o',client_id:'client',created_by:'driver',status:'searching'};
  const q=(row:Candidate,blocked=false)=>({one:async(sql:string)=>sql.includes('performer_blocks')?(blocked?{ok:1}:null):row}) as unknown as Queryable;
  assert.equal(await specializedConsultStillEligible(q(base),scoped,'master',options),true);
  assert.equal(await specializedConsultStillEligible(q({...base,extras:{}}),scoped,'master',options),false);
  assert.equal(await specializedConsultStillEligible(q(base,true),scoped,'master',options),false);
  assert.equal(await specializedConsultStillEligible(q(base),scoped,'client',options),false);
});
