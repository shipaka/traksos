import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup,ok } from './helpers.ts';
import { FleetOrganizationInvitations } from '../src/services/fleetOrganizationInvitations.ts';
import { FleetOrganizationMemberships } from '../src/services/fleetOrganizationMemberships.ts';
import { FleetOrganizationVehicleScope } from '../src/services/fleetOrganizationVehicleScope.ts';
import { readFleetMechanicCabinet } from '../src/services/fleetOrganizationCabinet.ts';

test('mechanic cabinet shows only current explicit grants, without sensitive or financial fields',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996664401'),b=await t.login('+79996664402');
    const mechanic=await t.login('+79996664403','driver'),stranger=await t.login('+79996664404','driver');
    const org=async(actor:string)=>{
      const id=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values ($1) returning id',[actor]))!.id;
      await t.db.query("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values ($1,$2,'owner',$2)",[id,actor]);
      return id;
    };
    const oa=await org(a.id),ob=await org(b.id);
    const car=async(token:string)=>ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',year:2020,plate:'А391АА178'},token));
    const v=await car(a.token),second=await car(a.token),ungranted=await car(a.token),foreign=await car(b.token);
    const invites=new FleetOrganizationInvitations(t.db),members=new FleetOrganizationMemberships(t.db),scopes=new FleetOrganizationVehicleScope(t.db);
    const i=await invites.create(a.id,oa,mechanic.id,'mechanic',3600);
    const {membershipId}=await invites.accept(mechanic.id,i.id);
    const list=(limit=100,after:string|null=null)=>readFleetMechanicCabinet(t.db,mechanic.id,oa,limit,after);
    assert.deepEqual(await list(),{vehicles:[],nextCursor:null});
    await assert.rejects(readFleetMechanicCabinet(t.db,stranger.id,oa,10));
    await assert.rejects(readFleetMechanicCabinet(t.db,mechanic.id,ob,10));
    const grant=await scopes.grant(a.id,oa,membershipId,v.id);
    await scopes.grant(a.id,oa,membershipId,second.id);
    const full=await list();
    assert.deepEqual(full.vehicles.map(x=>x.id),[v.id,second.id].sort());
    assert.ok(full.vehicles.every(x=>Object.keys(x).sort().join(',')==='brand,id,model,scopeId,year'));
    assert.ok(!full.vehicles.some(x=>[ungranted.id,foreign.id].includes(x.id)));
    const first=await list(1);
    assert.ok(first.nextCursor);
    const last=await list(1,first.nextCursor);
    assert.deepEqual([...first.vehicles,...last.vehicles],full.vehicles);
    assert.equal(last.nextCursor,null);
    await assert.rejects(list(101));
    await scopes.revoke(a.id,oa,grant.scopeId);
    assert.deepEqual((await list()).vehicles.map(x=>x.id),[second.id]);
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[second.id,b.id]);
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[second.id,a.id]);
    assert.deepEqual((await list()).vehicles,[]);
    await scopes.grant(a.id,oa,membershipId,v.id);
    await t.db.query('update users set delete_requested_at=now() where id=$1',[mechanic.id]);
    await assert.rejects(list());
    await t.db.query('update users set delete_requested_at=null where id=$1',[mechanic.id]);
    await members.end(a.id,oa,membershipId,'departure');
    await assert.rejects(list());
  }finally{await t.close();}
});
