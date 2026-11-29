import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';
import { FleetOrganizationInvitations } from '../src/services/fleetOrganizationInvitations.ts';

test('targeted organization invitations are single-use, revocable and isolated', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996663701'), b=await t.login('+79996663702');
    const driver=await t.login('+79996663703','driver'), other=await t.login('+79996663704','driver');
    const org=async(actor:string)=>{
      const id=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values ($1) returning id',[actor]))!.id;
      await t.db.query("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values ($1,$2,'owner',$2)",[id,actor]);
      return id;
    };
    const oa=await org(a.id),ob=await org(b.id);
    const s=new FleetOrganizationInvitations(t.db);
    await assert.rejects(s.create(b.id,oa,driver.id,'driver',3600));
    const i=await s.create(a.id,oa,driver.id,'mechanic',3600);
    const rival=await s.create(b.id,ob,driver.id,'driver',3600);
    await assert.rejects(s.accept(other.id,i.id));
    await assert.rejects(s.revoke(b.id,oa,i.id));
    const both=await Promise.all([s.accept(driver.id,i.id),s.accept(driver.id,i.id)]);
    assert.equal(both[0].membershipId,both[1].membershipId);
    assert.equal(both.filter(x=>x.replayed).length,1);
    await assert.rejects(s.accept(driver.id,rival.id));
    await assert.rejects(s.revoke(a.id,oa,i.id));
    assert.deepEqual(await t.db.one('select roles,owner_id from users where id=$1',[driver.id]),{roles:['driver'],owner_id:null});
    assert.equal((await t.db.one<{n:number}>('select count(*)::int n from fleet_organization_memberships where user_id=$1',[driver.id]))?.n,1);
    const expired=await s.create(a.id,oa,other.id,'driver',3600);
    await t.db.query("update fleet_organization_invitations set created_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' where id=$1",[expired.id]);
    await assert.rejects(s.accept(other.id,expired.id));
    const cancelled=await s.create(a.id,oa,other.id,'driver',3600);
    assert.deepEqual(await s.revoke(a.id,oa,cancelled.id),{revoked:true});
    assert.deepEqual(await s.revoke(a.id,oa,cancelled.id),{revoked:true});
    await assert.rejects(s.accept(other.id,cancelled.id));
    const beforeLoss=await s.create(a.id,oa,other.id,'driver',3600);
    await t.db.query("update fleet_organization_memberships set ended_at=now(),ended_by=$2,end_reason='fixture' where organization_id=$1 and user_id=$2",[oa,a.id]);
    await assert.rejects(s.accept(other.id,beforeLoss.id));
    const v=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},b.token));
    const fleet=ok(await t.api('GET','/api/fleet',undefined,b.token));
    ok(await t.api('POST','/api/qr/'+fleet.cars.find((x:any)=>x.id===v.id).qrCode+'/join',{},other.token));
    await assert.rejects(s.create(b.id,ob,other.id,'driver',3600));
    assert.equal((await t.db.one<{n:number}>('select count(*)::int n from fleet_organization_memberships where user_id=$1',[other.id]))?.n,0);
  }finally{await t.close();}
});
