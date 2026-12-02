import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';

test('organization foundation is empty, preserves legacy fleet, and retains membership history', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const a=await t.login('+79996663601');
    const b=await t.login('+79996663602');
    const driver=await t.login('+79996663603','driver');
    const vehicle=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',plate:'А361АА178'},a.token));
    const fleet=ok(await t.api('GET','/api/fleet',undefined,a.token));
    ok(await t.api('POST','/api/qr/'+fleet.cars[0].qrCode+'/join',{},driver.token));
    for(const table of ['fleet_organizations','fleet_organization_legal_profiles','fleet_organization_memberships']){
      assert.equal((await t.db.one<{n:number}>(`select count(*)::int n from ${table}`))?.n,0);
    }
    const org=async(actor:string)=>(await t.db.one<{id:string}>(
      'insert into fleet_organizations(created_by) values ($1) returning id',[actor]))!.id;
    const oa=await org(a.id),ob=await org(b.id);
    const profile=(id:string,revision:number,inn:string)=>t.db.query(
      "insert into fleet_organization_legal_profiles(organization_id,revision,legal_kind,legal_name,inn,recorded_by) values ($1,$2,'legal_entity','Fixture',$3,$4)",
      [id,revision,inn,a.id]);
    await profile(oa,1,'1234567890');
    await profile(oa,2,'1234567890');
    await assert.rejects(profile(oa,1,'1234567890'));
    await assert.rejects(profile(ob,1,'bad'));
    const add=(id:string,role:string,actor:string)=>
      t.db.one<{id:string}>('insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values ($1,$2,$3,$4) returning id',
        [id,driver.id,role,actor]);
    const first=(await add(oa,'driver',a.id))!.id;
    await assert.rejects(add(oa,'mechanic',a.id));
    await assert.rejects(add(ob,'mechanic',b.id));
    await assert.rejects(t.db.query('update fleet_organization_memberships set ended_at=now() where id=$1',[first]));
    await t.db.query("update fleet_organization_memberships set ended_at=now(),ended_by=$2,end_reason='fixture departure' where id=$1",[first,a.id]);
    const second=(await add(ob,'mechanic',b.id))!.id;
    assert.notEqual(first,second);
    const history=await t.db.query<{organization_id:string;member_role:string;current:boolean}>(
      'select organization_id,member_role,ended_at is null as current from fleet_organization_memberships where user_id=$1 order by started_at,id',[driver.id]);
    assert.equal(history.length,2);
    assert.ok(history.some(x=>x.organization_id===oa&&x.member_role==='driver'&&!x.current));
    assert.ok(history.some(x=>x.organization_id===ob&&x.member_role==='mechanic'&&x.current));
    // Empty foundation and synthetic rows do NOT change live authorization.
    assert.deepEqual(await t.db.one('select owner_id,driver_id from vehicles where id=$1',[vehicle.id]),{owner_id:a.id,driver_id:driver.id});
    assert.deepEqual(await t.db.one('select owner_id,roles from users where id=$1',[driver.id]),{owner_id:a.id,roles:['driver']});
    assert.notEqual((await t.api('GET','/api/fleet',undefined,driver.token)).status,200);
  } finally {await t.close();}
});
