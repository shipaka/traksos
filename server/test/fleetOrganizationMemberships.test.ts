import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';
import { FleetOrganizationInvitations } from '../src/services/fleetOrganizationInvitations.ts';
import { FleetOrganizationMemberships } from '../src/services/fleetOrganizationMemberships.ts';

test('membership departure preserves history and prevents pre-departure invitations from regranting access',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996663801'), b=await t.login('+79996663802');
    const employee=await t.login('+79996663803','driver');
    const org=async(actor:string)=>{
      const id=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values ($1) returning id',[actor]))!.id;
      const owner=(await t.db.one<{id:string}>("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values ($1,$2,'owner',$2) returning id",[id,actor]))!.id;
      return {id,owner};
    };
    const oa=await org(a.id),ob=await org(b.id);
    const invites=new FleetOrganizationInvitations(t.db), members=new FleetOrganizationMemberships(t.db);
    const first=await invites.create(a.id,oa.id,employee.id,'driver',3600);
    const sameOrgOld=await invites.create(a.id,oa.id,employee.id,'mechanic',3600);
    const otherOrgOld=await invites.create(b.id,ob.id,employee.id,'mechanic',3600);
    const {membershipId}=await invites.accept(employee.id,first.id);
    await assert.rejects(members.end(b.id,oa.id,membershipId,'foreign owner'));
    await assert.rejects(members.end(a.id,oa.id,oa.owner,'cannot remove owner'));
    await assert.rejects(members.end(a.id,oa.id,membershipId,'  '));
    const outcomes=await Promise.all([
      members.end(a.id,oa.id,membershipId,'departure'),
      members.end(a.id,oa.id,membershipId,'departure')
    ]);
    assert.equal(outcomes.filter(x=>x.replayed).length,1);
    assert.deepEqual(await t.db.one('select ended_by,end_reason from fleet_organization_memberships where id=$1',[membershipId]),{ended_by:a.id,end_reason:'departure'});
    await assert.rejects(invites.accept(employee.id,first.id));
    await assert.rejects(invites.accept(employee.id,sameOrgOld.id));
    await assert.rejects(invites.accept(employee.id,otherOrgOld.id));
    const next=await invites.create(b.id,ob.id,employee.id,'mechanic',3600);
    const joined=await invites.accept(employee.id,next.id);
    assert.notEqual(joined.membershipId,membershipId);
    const departed=await members.end(employee.id,ob.id,joined.membershipId,'self departure');
    assert.equal(departed.replayed,false);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int n from fleet_organization_memberships where user_id=$1 and ended_at is not null',[employee.id]))?.n,2);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int n from fleet_organization_memberships where user_id=$1 and ended_at is null',[employee.id]))?.n,0);
    assert.deepEqual(await t.db.one('select roles,owner_id from users where id=$1',[employee.id]),{roles:['driver'],owner_id:null});
  }finally{await t.close();}
});
