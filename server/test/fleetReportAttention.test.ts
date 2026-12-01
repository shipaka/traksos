import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {attentionAction,projectReportAttention,technicalInboxRefresh} from '../src/domain/fleetReportAttention.ts';
import type {DriverReport} from '../src/domain/fleetDriverReport.ts';
import {FleetDriverReports,type DriverReportAuthorizer} from '../src/services/fleetDriverReports.ts';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';

const r:DriverReport={id:randomUUID(),organizationId:randomUUID(),vehicleId:randomUUID(),
  ownershipPeriodId:randomUUID(),reporterId:randomUUID(),reporterMembershipId:randomUUID(),
  component:'private',symptoms:'private',observedAt:'2026-12-01T08:00:00Z',odometerKm:0,
  urgency:'urgent',revision:2,status:'reviewing',changedBy:randomUUID(),
  changedAt:'2026-12-01T09:00:00Z',event:'acknowledge',eventNote:'private',recommendation:null};
test('attention is role-aware; timestamps and urgency remain observations',()=>{
  assert.equal(attentionAction('mechanic','reviewing',true),true);
  assert.equal(attentionAction('mechanic','awaiting_owner',true),false);
  assert.equal(attentionAction('owner','awaiting_owner',true),true);
  assert.equal(attentionAction('owner','awaiting_owner',false),false);
  assert.equal(attentionAction('driver','submitted',true),false);
  const item=projectReportAttention(r,'mechanic',true,new Date('2026-12-01T10:01:00Z'));
  assert.equal(item.waitingMinutes,61);assert.equal(item.reportedUrgency,'urgent');
  assert.equal(item.needsAction,true);assert.equal('symptoms' in item,false);
  assert.equal('reporterId' in item,false);
  assert.equal(projectReportAttention(r,'mechanic',true,new Date('2026-12-01T08:00:00Z')).waitingMinutes,null);
  assert.deepEqual(technicalInboxRefresh(),{type:'fleet_technical_inbox_refresh'});
});
test('attention checks scope and capability before current-revision aggregate',async()=>{
  const actor:AuthUser={id:randomUUID(),roles:['driver'],status:'active',owner_id:null,phone:'',name:null};
  let canRead=false,role:'mechanic'|'driver'='mechanic',wrongOrg=false,queries=0;
  const q={async one(sql:string,p:unknown[]){
    queries++;assert.ok(sql.indexOf('order by revision desc limit 1')<sql.indexOf('where status=any'));
    assert.deepEqual(p,[r.organizationId,r.vehicleId,r.ownershipPeriodId,['submitted','reviewing','awaiting_owner'],true,['submitted','reviewing']]);
    return {counts:[{status:'reviewing',n:'23',urgent:'2',actionable:'23'}],items:Array.from({length:21},(_,i)=>({...r,id:i===0?r.id:randomUUID()}))};
  }} as unknown as Queryable;
  const acl:DriverReportAuthorizer={async withAccess(s,write,run){
    assert.equal(write,false);
    return run(q,{actorId:s.actor.id,organizationId:wrongOrg?randomUUID():s.organizationId,
      vehicleId:s.vehicleId,ownershipPeriodId:r.ownershipPeriodId,membershipId:randomUUID(),
      role,canRead,canSubmit:false,canReview:true,canDecide:false});
  }};
  const svc=new FleetDriverReports(acl,()=>new Date('2026-12-01T10:00:00Z'));
  const load=()=>svc.attention(actor,r.organizationId,r.vehicleId);
  await assert.rejects(load());canRead=true;role='driver';await assert.rejects(load());
  role='mechanic';wrongOrg=true;await assert.rejects(load());assert.equal(queries,0);
  wrongOrg=false;const result=await load();
  assert.equal(result.counts.find(c=>c.status==='reviewing')?.total,23);
  assert.equal(result.counts.find(c=>c.status==='reviewing')?.needsAction,23);
  assert.equal(result.items.length,20);assert.equal(result.truncated,true);assert.equal(queries,1);
});
