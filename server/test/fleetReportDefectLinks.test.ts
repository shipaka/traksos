import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {FleetReportDefectLinks,reportDefectLinkInput,type ReportLinkAuthorizer,type ReportLinkGrant} from '../src/services/fleetReportDefectLinks.ts';

test('report links require authorized sources, matching current revisions and a confirmed defect; retry is exact',async()=>{
  const actor:AuthUser={id:randomUUID(),roles:['driver'],status:'active',owner_id:null,phone:'',name:null};
  const org=randomUUID(),vehicle=randomUUID(),period=randomUUID(),reportId=randomUUID(),sheetId=randomUUID();
  let grant:ReportLinkGrant={actorId:actor.id,organizationId:org,vehicleId:vehicle,ownershipPeriodId:period,
    membershipId:randomUUID(),legacyOwnerId:randomUUID(),role:'mechanic',assignmentId:randomUUID(),
    canReadReports:true,canReadDefects:true,canLink:true,canReadTasks:false,sheetIds:[sheetId],taskIds:[]};
  const input={reportRevision:2,sheetId,sheetRevision:3,defectId:'d1'};
  const link={id:randomUUID(),report_revision:2,sheet_id:sheetId,sheet_revision:3,defect_id:'d1',linked_at:'2026-12-01T10:00:00Z'};
  let reportRev=2,confirmed=true,inserted=false,queries=0,audits=0;
  const q={async one(sql:string,p:unknown[]){
    queries++;
    if(sql.includes('from fleet_driver_report_revisions')){
      assert.deepEqual(p,[org,vehicle,period,reportId]);return {snapshot:{revision:reportRev,status:'reviewing'}};
    }
    if(sql.includes('from fleet_defect_sheets s')){
      assert.deepEqual(p,[org,vehicle,grant.legacyOwnerId,sheetId,3]);
      return {latest_revision:3,snapshot:{status:confirmed?'confirmed':'draft',observation:{defects:[{id:'d1'}]}}};
    }
    if(sql.includes('from fleet_report_defect_links'))return inserted?link:null;
    if(sql.includes('insert into fleet_report_defect_links')){
      assert.equal(p[8],actor.id);inserted=true;return link;
    }
    throw Error('unexpected query');
  },async query(sql:string){assert.ok(sql.includes('audit_log'));audits++;return []}} as unknown as Queryable;
  const acl:ReportLinkAuthorizer={async withAccess(_s,w,run){assert.equal(w,true);return run(q,grant)}};
  const svc=new FleetReportDefectLinks(acl),run=()=>svc.link(actor,org,vehicle,reportId,input);
  grant={...grant,canLink:false};await assert.rejects(run());assert.equal(queries,0);
  grant={...grant,canLink:true,sheetIds:[]};await assert.rejects(run());assert.equal(queries,0);
  grant={...grant,sheetIds:[sheetId]};confirmed=false;await assert.rejects(run());
  confirmed=true;reportRev=3;await assert.rejects(run());assert.equal(inserted,false);
  reportRev=2;assert.equal((await run()).replayed,false);assert.equal(audits,1);
  reportRev=3;assert.equal((await run()).replayed,true);assert.equal(audits,1);
  grant={...grant,ownershipPeriodId:randomUUID(),sheetIds:[]};await assert.rejects(run());
  assert.throws(()=>reportDefectLinkInput.parse({...input,autoCreateOrder:true}));
});
test('linked task preview requires separate permission and exact current assignment',async()=>{
  const actor:AuthUser={id:randomUUID(),roles:['driver'],status:'active',owner_id:null,phone:'',name:null};
  const org=randomUUID(),vehicle=randomUUID(),reportId=randomUUID(),sheetId=randomUUID(),taskId=randomUUID();
  const link={id:randomUUID(),report_revision:2,sheet_id:sheetId,sheet_revision:3,defect_id:'d1',linked_at:'2026-12-01T10:00:00Z'};
  let grant:ReportLinkGrant={actorId:actor.id,organizationId:org,vehicleId:vehicle,ownershipPeriodId:randomUUID(),
    membershipId:randomUUID(),legacyOwnerId:randomUUID(),role:'mechanic',assignmentId:randomUUID(),
    canReadReports:true,canReadDefects:true,canLink:false,canReadTasks:false,sheetIds:[sheetId],taskIds:[taskId]};
  let taskQueries=0;
  const q={async one(){return {snapshot:{revision:2,status:'reviewing'}}},
    async query(sql:string,p:unknown[]){
      if(sql.includes('fleet_technical_tasks')){
        taskQueries++;assert.ok(sql.includes('t.source_revision=l.sheet_revision'));
        assert.ok(sql.includes('t.source_defect_id=l.defect_id'));
        assert.deepEqual(p,[[link.id],[taskId],false,grant.assignmentId]);
        return [{link_id:link.id,task_id:taskId,revision:2,status:'approved',privateNote:'secret'}];
      }
      assert.equal(p[2],grant.ownershipPeriodId);assert.deepEqual(p[5],[sheetId]);return [link];
    }} as unknown as Queryable;
  const acl:ReportLinkAuthorizer={async withAccess(_s,w,run){assert.equal(w,false);return run(q,grant)}};
  const svc=new FleetReportDefectLinks(acl),load=()=>svc.list(actor,org,vehicle,reportId);
  assert.equal((await load()).items[0].tasks.state,'unavailable');assert.equal(taskQueries,0);
  grant={...grant,canReadTasks:true};
  const result=await load(),tasks=result.items[0].tasks;
  assert.equal(tasks.state,'available');
  if(tasks.state==='available')assert.deepEqual(tasks.items,[{taskId,revision:2,status:'approved'}]);
  grant={...grant,canReadDefects:false};await assert.rejects(load());
  assert.equal(taskQueries,1);
});
