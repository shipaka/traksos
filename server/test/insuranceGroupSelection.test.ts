import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {lockInsuranceGroupSelection} from '../src/services/insuranceGroupSelection.ts';

test('group selection locks existing owned garage vehicles and rejects mixed or invalid lists',async()=>{
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg');
    const a=await t.login('+79991234901','client'),b=await t.login('+79991234902','client');
    const actor=(await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[a.id]))!;
    const add=async(ownerId:string)=> (await t.db.one<{id:string}>(
      "insert into vehicles(owner_id,brand,model,year) values($1,'Test','Truck',2020) returning id",[ownerId]))!.id;
    const v1=await add(a.id),v2=await add(a.id),foreign=await add(b.id);
    const select=(ids:string[],limit=3,user=actor)=>t.db.tx(q=>lockInsuranceGroupSelection(q,user,ids,limit));
    assert.deepEqual(await select([v2,v1]),{ownerId:a.id,vehicleIds:[v2,v1]});
    const count=async()=>Number((await t.db.one<{n:number}>('select count(*)::int as n from vehicle_service_requests'))!.n);
    const before=await count();
    for(const ids of [[v1,foreign],[v1,'12345678-1234-4234-8234-000000000099']])
      await assert.rejects(select(ids),{status:404,code:'not_found'});
    for(const ids of [[v1,v1],[],['not-a-uuid']])
      await assert.rejects(select(ids),{status:400,code:'invalid_group_selection'});
    await assert.rejects(select([v1,v2],1),{status:400,code:'invalid_group_selection'});
    await assert.rejects(select([v1],3,{...actor,roles:['insurer']}),{status:403,code:'forbidden'});
    await assert.rejects(select([v1],3,{...actor,roles:['client','driver']}),{status:403,code:'forbidden'});
    await assert.rejects(select([v1],3,{...actor,owner_id:b.id}),{status:403,code:'forbidden'});
    assert.equal(await count(),before);
  }finally{await t.close();}
});

test('stale session cannot authorize revoked, deleting, preview or reassigned owner',async()=>{
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg');
    const a=await t.login('+79991234903','client'),b=await t.login('+79991234904','client');
    const actor=(await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[a.id]))!;
    const v=(await t.db.one<{id:string}>(
      "insert into vehicles(owner_id,brand,model,year) values($1,'Test','Truck',2020) returning id",[a.id]))!.id;
    const select=()=>t.db.tx(q=>lockInsuranceGroupSelection(q,actor,[v],1));
    await select();
    await t.db.query("update users set roles=array['insurer']::text[] where id=$1",[a.id]);
    await assert.rejects(select(),{status:403});
    await t.db.query("update users set roles=array['client']::text[],delete_requested_at=now() where id=$1",[a.id]);
    await assert.rejects(select(),{status:403});
    await t.db.query("update users set delete_requested_at=null,admin_preview_until=now()+interval '1 hour' where id=$1",[a.id]);
    await assert.rejects(select(),{status:403});
    await t.db.query("update users set admin_preview_until=null,status='blocked' where id=$1",[a.id]);
    await assert.rejects(select(),{status:403});
    await t.db.query("update users set status='active',owner_id=$2 where id=$1",[a.id,b.id]);
    await assert.rejects(select(),{status:403});
    await t.db.query("update users set owner_id=null where id=$1",[a.id]);
    await t.db.query("update vehicles set owner_id=$2 where id=$1",[v,b.id]);
    await assert.rejects(select(),{status:404});
  }finally{await t.close();}
});
