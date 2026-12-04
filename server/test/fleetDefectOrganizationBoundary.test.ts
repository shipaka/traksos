import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup, ok } from './helpers.ts';
import type { Queryable } from '../src/db/index.ts';
import { HttpError, type AuthUser } from '../src/http/router.ts';
import { FleetDefectSheetService } from '../src/services/fleetDefectSheet.ts';
import { FleetOrganizationDefectRead, type DefectOrganizationGrant,
  type DefectOrganizationRequest, type DefectOrganizationAuthorizer } from '../src/services/fleetOrganizationDefectRead.ts';
import { createDefectSheet } from '../src/domain/fleetDefectSheet.ts';

const actor=(id:string):AuthUser=>({id,roles:['client'],owner_id:null,status:'active',phone:'',name:null});
const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
const observation={observedAt:'2026-11-30T12:00:00Z',outcome:'defects_recorded',
  defects:[{id:'d1',component:'Пневмосистема',description:'Следы утечки'}]};
const at='2026-12-01T10:00:00Z';

test('organization read requires explicit defect capability and exact actor, org and vehicle',async()=>{
  const request={actor:actor(randomUUID()),organizationId:randomUUID(),vehicleId:randomUUID()};
  const grant:DefectOrganizationGrant={actorId:request.actor.id,organizationId:request.organizationId,
    vehicleId:request.vehicleId,legacyOwnerId:randomUUID(),membershipId:randomUUID(),
    vehicleScopeId:randomUUID(),organizationPeriodId:randomUUID(),canReadDefectSheets:true,notBefore:at};
  let queried=false;
  const q={query:async()=>{queried=true;return []},one:async()=>{queried=true;return null}} as Queryable;
  const authorize=(g:DefectOrganizationGrant):DefectOrganizationAuthorizer=>({
    async withAccess<T>(_r:DefectOrganizationRequest,read:(q:Queryable,g:DefectOrganizationGrant)=>Promise<T>){
      return read(q,g);
    },
  });
  for(const g of [{...grant,canReadDefectSheets:false},{...grant,actorId:randomUUID()},
    {...grant,organizationId:randomUUID()},{...grant,vehicleId:randomUUID()},
    {...grant,membershipId:''},{...grant,vehicleScopeId:''},{...grant,notBefore:'invalid'},{...grant,organizationPeriodId:''}]){
    await assert.rejects(new FleetOrganizationDefectRead(authorize(g)).list(request),status(403));
    assert.equal(queried,false);
  }
  assert.deepEqual(await new FleetOrganizationDefectRead(authorize(grant)).list(request),{items:[],nextAfter:null});
  assert.equal(queried,true);
});

test('legacy and explicit organization histories never cross even for one owner and vehicle',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79996665291'), mechanic=await t.login('+79996665292');
    const u=actor(owner.id);
    const car=ok(await t.api('POST','/api/vehicles',{brand:'Scania',model:'R',year:2018},owner.token));
    const service=new FleetDefectSheetService(t.db,()=>new Date(at));
    const legacy=(await service.mutate(u,car.id,randomUUID(),{kind:'create',observation})).item;
    const org=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values($1) returning id',[owner.id]))!.id, otherOrg=randomUUID();
    const member=(await t.db.one<{id:string}>("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values($1,$2,'owner',$2) returning id",[org,owner.id]))!.id;
    const period=(await t.db.one<{id:string}>("insert into fleet_defect_organization_periods(organization_id,owner_id,owner_membership_id,vehicle_id,evidence_digest,started_at) values($1,$2,$3,$4,$5,$6) returning id",[org,owner.id,member,car.id,'a'.repeat(64),at]))!.id;
    // Synthetic organization rows, NOT a permission grant or migration of legacy sheets.
    const seed=async(orgId:string,periodId:string|null)=>{
      const item=createDefectSheet(randomUUID(),observation,{actorId:owner.id,ownerId:owner.id,
        vehicleId:car.id,canEdit:true,canConfirm:true},at);
      const requestId=randomUUID();
      await t.db.query('insert into fleet_defect_sheets(id,owner_id,vehicle_id,created_at,organization_id,organization_period_id) values($1,$2,$3,$4,$5,$6)',
        [item.sheetId,owner.id,car.id,at,orgId,periodId]);
      await t.db.query('insert into fleet_defect_sheet_revisions(sheet_id,owner_id,vehicle_id,revision,request_id,request_hash,snapshot,changed_at) values($1,$2,$3,1,$4,$5,$6,$7)',
        [item.sheetId,owner.id,car.id,requestId,'a'.repeat(64),item,at]);
      return item;
    };
    const first=await seed(org,period),second=await seed(otherOrg,null),unbound=await seed(org,null);
    assert.deepEqual((await service.list(u,car.id)).items.map(x=>x.id),[legacy.sheetId]);
    await assert.rejects(service.history(u,car.id,first.sheetId),status(404));
    await assert.rejects(service.listPhotos(u,car.id,first.sheetId),status(404));
    await assert.rejects(service.photoFile(u,car.id,first.sheetId,randomUUID()),status(404));
    await assert.rejects(service.mutate(u,car.id,randomUUID(),{kind:'revise',sheetId:first.sheetId,
      expectedRevision:1,observation}),status(404));
    await assert.rejects(t.db.query('update fleet_defect_sheets set organization_id=$2 where id=$1',[legacy.sheetId,org]));
    const req={actor:actor(mechanic.id),organizationId:org,vehicleId:car.id};
    let allowed=true;
    // Fixture adapter proves the reader contract only, not #345 live ACL.
    const read=new FleetOrganizationDefectRead({
      async withAccess<T>(r:DefectOrganizationRequest,fn:(q:Queryable,g:DefectOrganizationGrant)=>Promise<T>){
        return t.db.tx(q=>fn(q,{actorId:mechanic.id,organizationId:org,vehicleId:car.id,
          legacyOwnerId:owner.id,membershipId:randomUUID(),vehicleScopeId:randomUUID(),organizationPeriodId:period,canReadDefectSheets:allowed,notBefore:at}));
      },
    });
    assert.deepEqual((await read.list(req)).items.map(x=>x.id),[first.sheetId]);
    const history=await read.history(req,first.sheetId);
    assert.equal(history.items[0].defects[0].description,'Следы утечки');
    assert.equal('observedBy' in history.items[0],false);
    assert.equal('photoIds' in history.items[0].defects[0],false);
    await assert.rejects(read.history(req,legacy.sheetId),status(404));
    await assert.rejects(read.history(req,second.sheetId),status(404));
    await assert.rejects(read.history(req,unbound.sheetId),status(404));
    await assert.rejects(read.list({...req,organizationId:otherOrg}),status(403));
    allowed=false;
    await assert.rejects(read.history(req,first.sheetId),status(403));
  }finally{await t.close()}
});
