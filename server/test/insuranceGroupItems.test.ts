import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {createInsuranceGroupDraft} from '../src/services/insuranceGroupDrafts.ts';
import {createInsuranceGroupItem} from '../src/services/insuranceGroupItems.ts';

test('canonical group items are atomic, independent and safe to replay',async()=>{
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg');
    const owner=await t.login('+79991234921','client'),other=await t.login('+79991234922','client'),agent=await t.login('+79991234923','client');
    await t.db.query("update users set roles=array_append(roles,'insurer') where id=$1",[agent.id]);
    const actor=(await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[owner.id]))!;
    const foreign=(await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[other.id]))!;
    const car=async(i:number,ownerId=owner.id)=>{
      const v={brand:'Scania',model:'R520',year:'2019',plate:'А'+(930+i)+'АА178',vin:'YS2R4X2000123456'+i,
        category:'N3',bodyType:'тягач',enginePower:'500',maximumMass:'19000',emptyMass:'8600',
        chassisNumber:'CH-12345',registrationCertificate:'78AB012345',engineNumber:'D1234',
        trailerPlate:'',registrationRegion:'Санкт-Петербург',usage:'Грузоперевозки'};
      const row=await t.db.one<{id:string}>('insert into vehicles(owner_id,brand,model,year,plate,vin) values($1,$2,$3,$4,$5,$6) returning id',[ownerId,v.brand,v.model,Number(v.year),v.plate,v.vin]);
      return {id:row!.id,input:{agentId:agent.id,consentToPartner:true as const,details:{applicant:{firstName:'Иван',lastName:'Тестов'},vehicle:v}}};
    };
    const a=await car(1),b=await car(2),c=await car(3),d=await car(4,other.id);
    const group=await createInsuranceGroupDraft(t.db,actor,randomUUID(),[a.id,b.id,c.id],4);
    const submit=(v:typeof a)=>createInsuranceGroupItem(t.db,actor,group.id,v.id,v.input);
    const first=await Promise.all([submit(a),submit(a),submit(a)]);
    assert.equal(new Set(first.map(x=>x.requestId)).size,1);
    assert.equal(first.filter(x=>!x.replayed).length,1);
    await assert.rejects(createInsuranceGroupItem(t.db,actor,group.id,a.id,{...a.input,comment:'changed'}),{status:409,code:'group_item_conflict'});
    await assert.rejects(createInsuranceGroupItem(t.db,foreign,group.id,d.id,d.input),{status:404});
    await assert.rejects(submit(d),{status:404});
    await t.db.query('delete from vehicles where id=$1',[c.id]);
    const wrong={...b,input:{...b.input,details:{...b.input.details,vehicle:{...b.input.details.vehicle,brand:'Wrong'}}}};
    await assert.rejects(submit(wrong),{status:400,code:'vehicle_conflict'});
    assert.equal((await t.db.query('select request_id from insurance_group_items where group_id=$1',[group.id])).length,1);
    const second=await submit(b);
    assert.notEqual(second.requestId,first[0].requestId);
    const rows=await t.db.query('select vehicle_id,request_id from insurance_group_items where group_id=$1',[group.id]);
    assert.equal(rows.length,2);
    assert.deepEqual(new Set(rows.map(x=>x.request_id)),new Set([first[0].requestId,second.requestId]));
    const canonical=await t.db.query('select id,vehicle_id,assigned_to,status,insurance_stage from vehicle_service_requests where owner_id=$1',[owner.id]);
    assert.equal(canonical.length,2);
    assert.ok(canonical.every(x=>x.assigned_to===agent.id&&x.status==='sent_to_partner'&&x.insurance_stage==='received'));
    assert.equal((await t.db.query('select id from insurance_thread_messages where sender_id=$1',[owner.id])).length,2);
    // Even terminal or missing canonical records must not recreate a group item.
    await t.db.query("update vehicle_service_requests set status='cancelled' where id=$1",[first[0].requestId]);
    assert.deepEqual(await submit(a),{requestId:first[0].requestId,replayed:true});
    await t.db.query('delete from vehicle_service_requests where id=$1',[first[0].requestId]);
    await assert.rejects(submit(a),{status:409,code:'group_item_reconcile'});
    assert.equal((await t.db.query('select request_id from insurance_group_items where group_id=$1',[group.id])).length,2);
  }finally{await t.close();}
});
