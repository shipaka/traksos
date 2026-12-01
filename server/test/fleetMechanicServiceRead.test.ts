import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {FleetMechanicServiceRead,repairPhase,type MechanicServiceAuthorizer,type MechanicServiceGrant} from '../src/services/fleetMechanicServiceRead.ts';

test('repair phases preserve source status and never infer physical completion',()=>{
  assert.equal(repairPhase('roadside','working'),'active');
  assert.equal(repairPhase('roadside','awaiting_owner'),'pending');
  assert.equal(repairPhase('roadside','no_performer'),'not_completed');
  assert.equal(repairPhase('workshop','waiting_part'),'active');
  assert.equal(repairPhase('workshop','closed'),'closed');
  assert.equal(repairPhase('workshop','new'),'pending');
  assert.equal(repairPhase('workshop','unknown'),'unknown');
});
test('maintenance and repair sections require separate exact-scope grants; source rows are allowlisted',async()=>{
  const actor:AuthUser={id:randomUUID(),roles:['driver'],status:'active',owner_id:null,phone:'',name:null};
  const org=randomUUID(),vehicle=randomUUID(),owner=randomUUID(),order=randomUUID(),booking=randomUUID();
  let grant:MechanicServiceGrant={actorId:actor.id,organizationId:org,vehicleId:vehicle,legacyOwnerId:owner,
    membershipId:randomUUID(),assignmentId:randomUUID(),canReadMaintenance:false,canReadRepairs:false,
    maintenanceRevisionIds:['7'],repairOrderIds:[order],workshopBookingIds:[booking],
    timeZone:'Europe/Moscow',leadDays:7,repairsTruncated:false};
  let queried=0;
  const q={async query(sql:string,params:unknown[]){
    queried++;
    if(sql.includes('fleet_maintenance_date_revisions')){
      assert.ok(sql.indexOf('distinct on (kind)')<sql.indexOf('where id=any'));
      assert.deepEqual(params,[owner,vehicle,['7']]);
      return [{id:'7',kind:'maintenance',due_on:'2026-12-01',source:'owner_confirmed'}];
    }
    assert.ok(sql.includes("service='repair'"));
    assert.deepEqual(params,[vehicle,owner,[order],[booking]]);
    return [{id:order,source:'roadside',status:'working',created_at:'2026-11-30T12:00:00Z',
      completed_at:null,planned_on:null,amount:12345,phone:'private'},
      {id:booking,source:'workshop',status:'closed',created_at:'2026-11-29T12:00:00Z',
        completed_at:'2026-11-30T12:00:00Z',planned_on:'2026-11-29'}];
  }} as unknown as Queryable;
  const acl:MechanicServiceAuthorizer={async withAccess(_s,_kind,read){return read(q,grant)}};
  const svc=new FleetMechanicServiceRead(acl,()=>new Date('2026-12-01T22:30:00Z'));
  await assert.rejects(svc.maintenance(actor,org,vehicle));
  await assert.rejects(svc.repairs(actor,org,vehicle));
  assert.equal(queried,0);
  grant={...grant,canReadMaintenance:true};
  const dates=await svc.maintenance(actor,org,vehicle);
  assert.equal(dates.today,'2026-12-02');
  assert.equal(dates.items[0].state,'available');
  assert.equal(dates.items[1].state,'unavailable');
  await assert.rejects(svc.repairs(actor,org,vehicle));
  grant={...grant,canReadRepairs:true};
  const repairs=await svc.repairs(actor,org,vehicle,'active');
  assert.equal(repairs.items.length,1);
  assert.equal(repairs.items[0].phase,'active');
  assert.equal('amount' in repairs.items[0],false);
  assert.equal('phone' in repairs.items[0],false);
  assert.equal((await svc.repairs(actor,org,vehicle)).items.length,2);
  grant={...grant,organizationId:randomUUID()};
  await assert.rejects(svc.repairs(actor,org,vehicle));
});
