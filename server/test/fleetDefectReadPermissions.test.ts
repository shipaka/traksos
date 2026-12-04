import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';
import {FleetDefectReadPermissions} from '../src/services/fleetDefectReadPermissions.ts';
import {FleetOrganizationDefectRead} from '../src/services/fleetOrganizationDefectRead.ts';
import {createDefectSheet} from '../src/domain/fleetDefectSheet.ts';
import {HttpError,type AuthUser} from '../src/http/router.ts';
const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
test('real defect read adapter: separate owner permission, current grant cutoff, revoke and regrant', {timeout:60000},async()=>{
 const t=await setup({fleetStaffPilotEnabled:true});
 try{
  const owner=await t.login('+79996665321'),mechanic=await t.login('+79996665322','driver'),stranger=await t.login('+79996665323');
  const org=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values ($1) returning id',[owner.id]))!.id;
  await t.db.query("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values ($1,$2,'owner',$2)",[org,owner.id]);
  const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},owner.token));
  const root='/api/fleet/staff',path=root+'/organizations/'+org;
  const invitation=ok(await t.api('POST',path+'/invite',{phone:'+79996665322'},owner.token));
  const member=ok(await t.api('POST',root+'/invitations/'+invitation.id+'/accept',{},mechanic.token));
  const grant=ok(await t.api('POST',path+'/members/'+member.membershipId+'/vehicles',{vehicleId:car.id},owner.token));
  const permissions=new FleetDefectReadPermissions(t.db),read=new FleetOrganizationDefectRead(permissions);
  const actor=(id:string):AuthUser=>({id,roles:['driver'],status:'active',owner_id:null,phone:'',name:null});
  const req={actor:actor(mechanic.id),organizationId:org,vehicleId:car.id};
  const seed=async(orgId:string|null,at:string)=>{
    const sheet=createDefectSheet(randomUUID(),{observedAt:at,outcome:'defects_recorded',defects:[{id:'d1',component:'Пневмосистема',description:'Синтетический дефект'}]},
      {actorId:owner.id,ownerId:owner.id,vehicleId:car.id,canEdit:true,canConfirm:false},at);
    await t.db.query('insert into fleet_defect_sheets(id,owner_id,vehicle_id,created_at,organization_id) values($1,$2,$3,$4,$5)',[sheet.sheetId,owner.id,car.id,at,orgId]);
    await t.db.query('insert into fleet_defect_sheet_revisions(sheet_id,owner_id,vehicle_id,revision,request_id,request_hash,snapshot,changed_at) values($1,$2,$3,1,$4,$5,$6,$7)',[sheet.sheetId,owner.id,car.id,randomUUID(),'a'.repeat(64),sheet,at]);
    return sheet.sheetId;
  };
  const old=await seed(org,'2025-01-01T00:00:00Z');
  await assert.rejects(read.list(req),status(403));
  await assert.rejects(permissions.set(stranger.id,org,grant.scopeId,true),status(403));
  await assert.rejects(permissions.set(mechanic.id,org,grant.scopeId,true),status(403));
  const allowed=await permissions.set(owner.id,org,grant.scopeId,true);
  assert.equal((await permissions.set(owner.id,org,grant.scopeId,true)).id,allowed.id);
  // DB timestamp rounded up by one millisecond avoids JS millisecond truncation.
  const stamp=async()=>new Date((await t.db.one<{at:Date}>("select clock_timestamp()+interval '1 millisecond' as at"))!.at).toISOString();
  const recent=await seed(org,await stamp());
  const legacy=await seed(null,await stamp());
  assert.deepEqual((await read.list(req)).items.map(x=>x.id),[recent]);
  assert.equal((await read.history(req,recent)).items[0].defects[0].description,'Синтетический дефект');
  await assert.rejects(read.history(req,old),status(404));
  await assert.rejects(read.history(req,legacy),status(404));
  await permissions.set(owner.id,org,grant.scopeId,false);
  await assert.rejects(read.list(req),status(403));
  const again=await permissions.set(owner.id,org,grant.scopeId,true);
  assert.notEqual(again.id,allowed.id);
  assert.deepEqual((await read.list(req)).items,[]);
  ok(await t.api('POST',path+'/grants/'+grant.scopeId+'/revoke',{},owner.token));
  await assert.rejects(read.list(req),status(403));
  const fresh=ok(await t.api('POST',path+'/members/'+member.membershipId+'/vehicles',{vehicleId:car.id},owner.token));
  assert.notEqual(fresh.scopeId,grant.scopeId);
  await assert.rejects(read.list(req),status(403));
  await assert.rejects(permissions.set(owner.id,org,grant.scopeId,true),status(403));
 }finally{await t.close();}
});
