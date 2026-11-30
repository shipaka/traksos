import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {createInsuranceGroupDraft} from '../src/services/insuranceGroupDrafts.ts';

test('concurrent exact group retries create one draft, conflicting selection never overwrites it',async()=>{
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg');
    const a=await t.login('+79991234911','client'),b=await t.login('+79991234912','client');
    const actor=async(id:string)=>(await t.db.one<AuthUser>(
      'select id,phone,name,roles,status,owner_id from users where id=$1',[id]))!;
    const owner=await actor(a.id),other=await actor(b.id);
    const vehicle=async(ownerId:string)=>(await t.db.one<{id:string}>(
      "insert into vehicles(owner_id,brand,model,year) values($1,'Test','Truck',2020) returning id",[ownerId]))!.id;
    const v1=await vehicle(a.id),v2=await vehicle(a.id),v3=await vehicle(b.id);
    const key=randomUUID(),create=(ids:string[])=>createInsuranceGroupDraft(t.db,owner,key,ids,4);
    const result=await Promise.all([create([v2,v1]),create([v2,v1]),create([v2,v1])]);
    assert.equal(new Set(result.map(x=>x.id)).size,1);
    assert.equal(result.filter(x=>!x.replayed).length,1);
    assert.deepEqual(result[0].vehicleIds,[v2,v1]);
    assert.equal(result[0].state,'draft');
    await assert.rejects(create([v1,v2]),{status:409,code:'group_key_conflict'});
    await assert.rejects(create([v3]),{status:404});
    await assert.rejects(createInsuranceGroupDraft(t.db,other,key,[v1],4),{status:404});
    const independent=await createInsuranceGroupDraft(t.db,other,key,[v3],4);
    assert.notEqual(independent.id,result[0].id);
    const rows=await t.db.query('select owner_id,vehicle_ids from insurance_group_drafts order by owner_id');
    assert.equal(rows.length,2);
    assert.deepEqual(rows.find(x=>x.owner_id===a.id)?.vehicle_ids,[v2,v1]);
    const requests=await t.db.one<{n:number}>('select count(*)::int as n from vehicle_service_requests');
    assert.equal(requests?.n,0);
    const messages=await t.db.one<{n:number}>('select count(*)::int as n from insurance_thread_messages');
    assert.equal(messages?.n,0);
    // Draft selection is not a legal or technical reason to block deletion.
    await t.db.query('delete from vehicles where id=$1',[v2]);
    await assert.rejects(create([v2,v1]),{status:404});
    await t.db.query("update users set status='blocked' where id=$1",[a.id]);
    await assert.rejects(create([v1]),{status:403});
    await assert.rejects(createInsuranceGroupDraft(t.db,other,'invalid',[v3],4),{status:400});
    assert.equal((await t.db.query('select id from insurance_group_drafts')).length,2);
  }finally{await t.close();}
});
