import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import {registerInsuranceGroupRoutes} from '../src/http/insuranceGroupRoutes.ts';
import {createInsuranceGroupDraft} from '../src/services/insuranceGroupDrafts.ts';
import {insuranceGroupCapability,listInsuranceGroups} from '../src/services/insuranceGroupRecovery.ts';
import {readInsuranceGroup} from '../src/services/insuranceGroupRead.ts';

test('durable group recovery is paginated, owner scoped and survives vehicle removal', {timeout:60000},async()=>{
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg');
    const a=await t.login('+79991234951','client'),b=await t.login('+79991234952','client');
    const actor=(await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[a.id]))!;
    const foreign=(await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[b.id]))!;
    const car=async(owner:string)=>(await t.db.one<{id:string}>(`insert into vehicles(owner_id,brand) values($1,'DAF') returning id`,[owner]))!.id;
    const vehicle=await car(a.id),otherVehicle=await car(b.id);
    const group=await createInsuranceGroupDraft(t.db,actor,randomUUID(),[vehicle],1);
    const other=await createInsuranceGroupDraft(t.db,foreign,randomUUID(),[otherVehicle],1);
    for(let i=0;i<30;i++){
      await t.db.query(`insert into insurance_group_drafts(id,owner_id,retry_key,vehicle_ids,created_at)
        values($1,$2,$3,$4::uuid[],'2026-12-01T10:00:00.123456Z')`,[randomUUID(),a.id,randomUUID(),[vehicle]]);
    }
    await t.db.query("update insurance_group_drafts set created_at='2026-12-01T10:00:00.123456Z' where id=$1",[group.id]);
    assert.deepEqual(await insuranceGroupCapability(t.db,actor,1),{enabled:true,maxVehicles:1});
    const first=await listInsuranceGroups(t.db,actor);
    assert.equal(first.items.length,30);
    assert.equal(first.nextCursor,first.items.at(-1)?.id);
    const second=await listInsuranceGroups(t.db,actor,first.nextCursor);
    assert.equal(second.items.length,1);
    assert.equal(second.nextCursor,null);
    assert.equal(new Set([...first.items,...second.items].map(x=>x.id)).size,31);
    assert.ok([...first.items,...second.items].every(x=>x.vehicleCount===1));
    assert.deepEqual(Object.keys(first.items[0]!).sort(),['createdAt','id','vehicleCount']);
    assert.ok(!JSON.stringify(first).includes(vehicle));
    assert.deepEqual((await listInsuranceGroups(t.db,foreign)).items.map(x=>x.id),[other.id]);
    await assert.rejects(listInsuranceGroups(t.db,actor,other.id),{status:404});
    await assert.rejects(listInsuranceGroups(t.db,actor,'invalid'),{status:400});
    await t.db.query('delete from vehicles where id=$1',[vehicle]);
    assert.deepEqual((await listInsuranceGroups(t.db,actor)).items,first.items);
    assert.deepEqual((await readInsuranceGroup(t.db,actor,group.id)).items,[{position:1,state:'unavailable'}]);
    const r=new Router();
    const options={parseManualInsurance:()=>{throw new Error('not called');},notifyCreated:()=>{throw new Error('not called');}};
    assert.equal(registerInsuranceGroupRoutes(r,t.db,options),false);
    assert.equal(r.match('GET','/api/insurance/groups'),null);
    assert.equal(registerInsuranceGroupRoutes(r,t.db,{...options,enabled:true,maxVehicles:1}),true);
    const route=r.match('GET','/api/insurance/groups')!;
    assert.equal(route.route.auth,true);
    await assert.rejects(async()=>route.route.handler({user:actor,query:new URLSearchParams('before='+other.id)}),{status:404});
    await assert.rejects(async()=>route.route.handler({user:actor,query:new URLSearchParams('before='+group.id+'&before='+group.id)}),{status:400});
    assert.deepEqual(await route.route.handler({user:actor,query:new URLSearchParams()}),first);
    await t.db.query("update users set roles=array_remove(roles,'client') where id=$1",[a.id]);
    assert.deepEqual(await insuranceGroupCapability(t.db,actor,1),{enabled:false});
    await assert.rejects(listInsuranceGroups(t.db,actor),{status:403});
    assert.equal((await t.db.query('select id from insurance_group_drafts where owner_id=$1',[a.id])).length,31);
  }finally{await t.close();}
});
