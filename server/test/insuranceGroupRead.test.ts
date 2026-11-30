import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {createInsuranceGroupDraft} from '../src/services/insuranceGroupDrafts.ts';
import {createInsuranceGroupItem} from '../src/services/insuranceGroupItems.ts';
import {readInsuranceGroup} from '../src/services/insuranceGroupRead.ts';

test('group progress reads only live owner scope and never retries a missing linked request',async()=>{
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg');
    const owner=await t.login('+79991234931','client'),other=await t.login('+79991234932','client'),agent=await t.login('+79991234933','client');
    await t.db.query("update users set roles=array_append(roles,'insurer') where id=$1",[agent.id]);
    const actor=(await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[owner.id]))!;
    const foreign=(await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[other.id]))!;
    const car=async(i:number)=>{
      const v={brand:'Scania',model:'R520',year:'2019',plate:'А'+(950+i)+'АА178',vin:'YS2R4X2000123456'+i,
        category:'N3',bodyType:'тягач',enginePower:'500',maximumMass:'19000',emptyMass:'8600',
        chassisNumber:'CH-12345',registrationCertificate:'78AB012345',engineNumber:'D1234',
        trailerPlate:'',registrationRegion:'Санкт-Петербург',usage:'Грузоперевозки'};
      const row=await t.db.one<{id:string}>('insert into vehicles(owner_id,brand,model,year,plate,vin) values($1,$2,$3,$4,$5,$6) returning id',[owner.id,v.brand,v.model,Number(v.year),v.plate,v.vin]);
      return {id:row!.id,input:{agentId:agent.id,consentToPartner:true as const,details:{applicant:{firstName:'Иван',lastName:'Тестов'},vehicle:v}}};
    };
    const a=await car(1),b=await car(2),c=await car(3),d=await car(4);
    const group=await createInsuranceGroupDraft(t.db,actor,randomUUID(),[b.id,a.id,c.id,d.id],4);
    const initial=await readInsuranceGroup(t.db,actor,group.id);
    assert.deepEqual(initial.retryVehicleIds,[b.id,a.id,c.id,d.id]);
    const first=await createInsuranceGroupItem(t.db,actor,group.id,a.id,a.input);
    const missing=await createInsuranceGroupItem(t.db,actor,group.id,c.id,c.input);
    await t.db.query("update vehicle_service_requests set status='cancelled' where id=$1",[first.requestId]);
    await t.db.query('delete from vehicle_service_requests where id=$1',[missing.requestId]);
    await t.db.query('delete from vehicles where id=$1',[d.id]);
    const progress=await readInsuranceGroup(t.db,actor,group.id);
    assert.deepEqual(progress.items,[
      {position:1,vehicleId:b.id,state:'not_created',retryable:true},
      {position:2,vehicleId:a.id,state:'created',requestId:first.requestId,requestStatus:'cancelled',insuranceStage:'received'},
      {position:3,vehicleId:c.id,state:'reconcile'},
      {position:4,state:'unavailable'},
    ]);
    assert.deepEqual(progress.retryVehicleIds,[b.id]);
    assert.deepEqual([progress.created,progress.notCreated,progress.reconcile,progress.unavailable,progress.allRequestsCreated],[1,1,1,1,false]);
    assert.ok(!JSON.stringify(progress).includes(missing.requestId));
    assert.ok(!JSON.stringify(progress).includes(d.id));
    assert.ok(!JSON.stringify(progress).includes('Тестов'));
    await assert.rejects(readInsuranceGroup(t.db,foreign,group.id),{status:404});
    await assert.rejects(readInsuranceGroup(t.db,{...actor,owner_id:other.id},group.id),{status:403});
    await t.db.query("update users set roles=array_remove(roles,'client') where id=$1",[owner.id]);
    await assert.rejects(readInsuranceGroup(t.db,actor,group.id),{status:404});
  }finally{await t.close();}
});
