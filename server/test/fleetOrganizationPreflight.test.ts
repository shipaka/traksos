import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup,ok } from './helpers.ts';
import { readFleetOrganizationPreflight } from '../src/services/fleetOrganizationPreflight.ts';

test('legacy migration preflight flags inconsistent links without granting or migrating anything',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996664001'),b=await t.login('+79996664002');
    const good=await t.login('+79996664003','driver'),stale=await t.login('+79996664004','driver');
    const mixed=await t.login('+79996664005','driver');
    const car=async(token:string)=>ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},token));
    const va=await car(a.token),vb=await car(a.token),vc=await car(b.token);
    await t.db.query('update users set owner_id=$2 where id=any($1::uuid[])',[[good.id,stale.id,mixed.id],a.id]);
    await t.db.query('update vehicles set driver_id=$2,driver_since=now() where id=$1',[va.id,good.id]);
    await t.db.query('update vehicles set driver_id=$2,driver_since=null where id=$1',[vb.id,mixed.id]);
    await t.db.query("update vehicles set driver_id=$2,driver_since=now()+interval '1 day' where id=$1",[vc.id,mixed.id]);
    const before=await t.db.query('select id,owner_id,driver_id,driver_since from vehicles order by id');
    const all=await readFleetOrganizationPreflight(t.db,200);
    assert.equal(all.coverage,'legacy_links_only');
    assert.equal(all.automaticMigrationAllowed,false);
    const byId=new Map(all.findings.map(x=>[x.userId,x]));
    assert.deepEqual(byId.get(a.id)?.ownerReasons,[]);
    assert.deepEqual(byId.get(good.id)?.driverReasons,[]);
    assert.ok(byId.get(stale.id)?.driverReasons?.includes('no_current_vehicle_link'));
    assert.ok(byId.get(mixed.id)?.driverReasons?.includes('multiple_vehicle_links'));
    assert.ok(byId.get(mixed.id)?.driverReasons?.includes('vehicle_employer_mismatch'));
    assert.ok(byId.get(mixed.id)?.driverReasons?.includes('unknown_or_invalid_assignment_start'));
    assert.equal(byId.get(mixed.id)?.missingAssignmentDateCount,1);
    assert.equal(byId.get(mixed.id)?.futureAssignmentDateCount,1);
    const paged:string[]=[];let cursor:string|null=null;
    do{
      const page=await readFleetOrganizationPreflight(t.db,1,cursor);
      paged.push(...page.findings.map(x=>x.userId));cursor=page.nextCursor;
    }while(cursor!==null);
    assert.deepEqual(paged,all.findings.map(x=>x.userId));
    await assert.rejects(readFleetOrganizationPreflight(t.db,201));
    await assert.rejects(readFleetOrganizationPreflight(t.db,1,'not-uuid'));
    assert.deepEqual(await t.db.query('select id,owner_id,driver_id,driver_since from vehicles order by id'),before);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int n from fleet_organizations'))?.n,0);
    await t.db.query('insert into fleet_organizations(created_by) values ($1)',[a.id]);
    const reviewed=await readFleetOrganizationPreflight(t.db,200);
    assert.ok(reviewed.findings.find(x=>x.userId===a.id)?.ownerReasons?.includes('existing_registry_requires_review'));
    assert.ok(reviewed.findings.find(x=>x.userId===good.id)?.driverReasons?.includes('employer_registry_requires_review'));
  }finally{await t.close();}
});
