import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';
import {FleetOrganizationDefectWriter,type DefectWriterGrant,type DefectWriterAuthority} from '../src/services/fleetOrganizationDefectWriter.ts';
import {FleetDefectSheetService} from '../src/services/fleetDefectSheet.ts';
import {HttpError,type AuthUser} from '../src/http/router.ts';
const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
test('staged organization writer: exact period, independent authority, immutable revisions and replay', {timeout:60000},async()=>{
 const t=await setup();
 try{
  const owner=await t.login('+79996665401'),other=await t.login('+79996665402');
  const car=ok(await t.api('POST','/api/vehicles',{brand:'MAN',model:'TGX'},owner.token));
  const org=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values($1) returning id',[owner.id]))!.id;
  const membership=(await t.db.one<{id:string}>("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values($1,$2,'owner',$2) returning id",[org,owner.id]))!.id;
  const actor:AuthUser={id:owner.id,roles:['client'],owner_id:null,status:'active',phone:'',name:null};
  const request={actor,organizationId:org,vehicleId:car.id};
  const period=(await t.db.one<{id:string}>(`insert into fleet_defect_organization_periods
    (organization_id,owner_id,owner_membership_id,vehicle_id,evidence_digest) values($1,$2,$3,$4,$5) returning id`,
    [org,owner.id,membership,car.id,'a'.repeat(64)]))!.id;
  let grant:DefectWriterGrant={actorId:owner.id,organizationId:org,vehicleId:car.id,ownerId:owner.id,periodId:period,membershipId:membership,
    role:'owner',canEdit:true,canConfirm:false,notBefore:'2000-01-01T00:00:00Z'};
  // Synthetic independent authority: verifies storage contract only. This
  // is deliberately NOT a production verified legal-period provider.
  const authority:DefectWriterAuthority={withAccess:async(_request,_kind,write)=>t.db.tx(q=>write(q,grant))};
  const writer=new FleetOrganizationDefectWriter(authority);
  const observation={observedAt:new Date((await t.db.one<{at:Date}>('select clock_timestamp() as at'))!.at).toISOString(),outcome:'defects_recorded',
    defects:[{id:'d1',component:'Электрика',description:'Синтетическое замечание'}]};
  const cmd={kind:'create',observation};
  const key=randomUUID();
  await assert.rejects(writer.mutate(request,randomUUID(),{kind:'create',observation:{...observation,observedAt:'2025-01-01T00:00:00Z'}}),status(400));
  grant={...grant,canEdit:false};
  await assert.rejects(writer.mutate(request,key,cmd),status(403));
  grant={...grant,canEdit:true};
  const first=(await writer.mutate(request,key,cmd)).item;
  assert.equal(first.revision,1);
  assert.equal((await writer.mutate(request,key,cmd)).replayed,true);
  await assert.rejects(writer.mutate(request,key,{kind:'create',observation:{...observation,note:'changed'}}),status(409));
  const revise={kind:'revise',sheetId:first.sheetId,expectedRevision:1,observation};
  const second=(await writer.mutate(request,randomUUID(),revise)).item;
  assert.equal(second.revision,2);
  await assert.rejects(writer.mutate(request,randomUUID(),revise),status(409));
  const confirm={kind:'confirm',sheetId:first.sheetId,expectedRevision:2,note:'Подтверждение владельца'};
  await assert.rejects(writer.mutate(request,randomUUID(),confirm),status(403));
  grant={...grant,canConfirm:true};
  assert.equal((await writer.mutate(request,randomUUID(),confirm)).item.status,'confirmed');
  assert.equal((await new FleetDefectSheetService(t.db).list(actor,car.id)).items.length,0);
  assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from fleet_defect_sheet_revisions where sheet_id=$1',[first.sheetId]))?.n,3);
  await assert.rejects(t.db.query('update fleet_defect_sheets set organization_period_id=null where id=$1',[first.sheetId]));
  // Change and return to the same personal owner cannot resurrect this period.
  await t.db.query('update vehicles set owner_id=$2 where id=$1',[car.id,other.id]);
  await t.db.query('update vehicles set owner_id=$2 where id=$1',[car.id,owner.id]);
  await assert.rejects(writer.mutate(request,key,cmd),status(403));
  await assert.rejects(t.db.query('update fleet_defect_organization_periods set invalidated_at=null where id=$1',[period]));
 }finally{await t.close();}
});
