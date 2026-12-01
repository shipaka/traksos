import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup,ok } from './helpers.ts';
import { Router,type AuthUser } from '../src/http/router.ts';
import { FleetOrganizationInvitations } from '../src/services/fleetOrganizationInvitations.ts';
import { FleetOrganizationMemberships } from '../src/services/fleetOrganizationMemberships.ts';
import { FleetOrganizationVehicleScope } from '../src/services/fleetOrganizationVehicleScope.ts';
import { FleetDefectReadGrants,FleetDefectLiveReadAuthorizer } from '../src/services/fleetDefectReadGrants.ts';
import { FleetOrganizationDefectRead } from '../src/services/fleetOrganizationDefectRead.ts';
import { FleetMechanicDesk } from '../src/services/fleetMechanicDesk.ts';
import { registerFleetMechanicDeskRoutes } from '../src/http/fleetMechanicDeskRoutes.ts';
import { createDefectSheet,reviseDefectSheet } from '../src/domain/fleetDefectSheet.ts';

const actor=(id:string):AuthUser=>({id,roles:['driver'],status:'active',owner_id:null,phone:'',name:null});
test('mechanic desk lists assigned vehicles and only organization-scoped latest observations',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996665311'),m=await t.login('+79996665312','driver');
    const org=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values($1) returning id',[a.id]))!.id;
    const foreign=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values($1) returning id',[a.id]))!.id;
    await t.db.query("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values($1,$2,'owner',$2)",[org,a.id]);
    const v=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token));
    const other=ok(await t.api('POST','/api/vehicles',{brand:'MAN',model:'TGX'},a.token));
    const invitations=new FleetOrganizationInvitations(t.db),scopes=new FleetOrganizationVehicleScope(t.db);
    const invitation=await invitations.create(a.id,org,m.id,'mechanic',3600);
    const {membershipId}=await invitations.accept(m.id,invitation.id);
    const {scopeId}=await scopes.grant(a.id,org,membershipId,v.id);
    // Test-only verified binding; production binding is not implemented.
    const binding=async()=>true;
    const grants=new FleetDefectReadGrants(t.db,binding);
    const desk=new FleetMechanicDesk(t.db,new FleetOrganizationDefectRead(new FleetDefectLiveReadAuthorizer(t.db,binding)));
    const u=actor(m.id);
    assert.deepEqual((await desk.vehicles(u,org)).vehicles.map(x=>x.id),[v.id]);
    assert.equal((await desk.overview(u,org,v.id)).defects.state,'unavailable');
    const g=await grants.grant(a.id,org,scopeId);
    const observation={observedAt:'2026-11-30T12:00:00Z',outcome:'defects_recorded',
      defects:[{id:'d',component:'Пневмосистема',description:'Проверить утечку'}]};
    const access={actorId:a.id,ownerId:a.id,vehicleId:v.id,canEdit:true,canConfirm:true};
    const at='2026-12-01T10:00:00Z';
    async function seed(scope:string|null){
      const first=createDefectSheet(randomUUID(),observation,access,at);
      const latest=reviseDefectSheet(first,1,{...observation,outcome:'incomplete',defects:[]},access,at);
      await t.db.query('insert into fleet_defect_sheets(id,owner_id,vehicle_id,created_at,organization_id) values($1,$2,$3,$4,$5)',
        [first.sheetId,a.id,v.id,at,scope]);
      for(const row of [first,latest])await t.db.query(
        'insert into fleet_defect_sheet_revisions(sheet_id,owner_id,vehicle_id,revision,request_id,request_hash,snapshot,changed_at) values($1,$2,$3,$4,$5,$6,$7,$8)',
        [row.sheetId,a.id,v.id,row.revision,randomUUID(),'a'.repeat(64),row,at]);
      return first.sheetId;
    }
    const id=await seed(org),foreignSheet=await seed(foreign);await seed(null);
    const overview=await desk.overview(u,org,v.id);
    assert.equal(overview.defects.state,'available');
    if(overview.defects.state!=='available')throw Error('missing grant');
    assert.deepEqual(overview.defects.items.map(x=>[x.sheetId,x.revision,x.outcome,x.defectCount]),[[id,2,'incomplete',0]]);
    assert.equal(overview.repairs.state,'not_enabled');
    assert.equal(overview.maintenance.state,'not_enabled');
    assert.equal(overview.tasks.state,'not_enabled');
    assert.equal((await desk.overview(u,org,other.id)).defects.state,'unavailable');
    assert.deepEqual((await desk.history(u,org,v.id,id)).items.map(x=>x.revision),[2,1]);
    await assert.rejects(desk.history(u,org,v.id,foreignSheet));
    await grants.revoke(a.id,org,g.grantId);
    assert.equal((await desk.overview(u,org,v.id)).defects.state,'unavailable');
    await assert.rejects(desk.history(u,org,v.id,id));
    await new FleetOrganizationMemberships(t.db).end(a.id,org,membershipId,'departure');
    await assert.rejects(desk.vehicles(u,org));
  }finally{await t.close()}
});
test('mechanic desk registrar has only authenticated GET routes',()=>{
  const r=new Router();registerFleetMechanicDeskRoutes(r,{} as FleetMechanicDesk);
  const root='/api/fleet/organizations/o/mechanic/vehicles';
  for(const path of [root,root+'/v/overview',root+'/v/defect-sheets',root+'/v/defect-sheets/s'])
    assert.equal(r.match('GET',path)?.route.auth,true);
  assert.equal(r.match('POST',root),null);
  assert.equal(r.match('DELETE',root+'/v/defect-sheets/s'),null);
});
