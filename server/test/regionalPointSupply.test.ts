import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRegionalPointSupply } from '../src/services/regionalPointSupply.ts';
import { setup } from './helpers.ts';
import type { Queryable } from '../src/db/index.ts';

const scope={service:'electric' as const,lat:59.934,lng:30.315,brand:'DAF',groupTrip:false};
const policy={radiusKm:30,maxLocationAgeMs:600000,cashDebtLimit:300000};

test('current point supply excludes busy, unverified, stale, unrelated and preview profiles', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const add=async(n:number,change:string='')=>{
      const a=await t.login('+799966636'+String(n).padStart(2,'0'),'master');
      await t.db.query(`insert into performer_profiles(user_id,kind,specialties,verification,line_status,lat,lng,location_at)
        values($1,'master',array['electric','diag'],'approved','online',59.934,30.315,now())
        on conflict(user_id) do update set specialties=excluded.specialties,verification='approved',line_status='online',
          lat=excluded.lat,lng=excluded.lng,location_at=excluded.location_at,paused=false`,[a.id]);
      if(change)await t.db.query('update performer_profiles set '+change+' where user_id=$1',[a.id]);
      return a.id;
    };
    const good=await add(1);
    await add(2,"location_at=now()-interval '1 hour'");
    await add(3,'lat=55.75,lng=37.62');
    await add(4,"verification='pending'");
    await add(5,"line_status='busy'");
    await add(6,"specialties=array['air']");
    await add(7,"brands='{\"DAF\":\"refuse\"}'::jsonb");
    const preview=await add(8);
    await t.db.query("update users set admin_preview_until=now()+interval '1 day' where id=$1",[preview]);
    await add(9,"extras='{\"vacation\":true}'::jsonb");
    await add(10,"location_at=now()+interval '1 day'");
    const occupied=await add(11);
    const client=await t.login('+79996663699');
    await t.db.query("insert into orders(client_id,created_by,service,status,performer_id) values($1,$1,'electric','accepted',$2)",[client.id,occupied]);
    const r=await readRegionalPointSupply(t.db,scope,policy,'production');
    assert.equal(r.coverage,'partial');
    assert.deepEqual(r.counts,{nearbyVerifiedOnline:1,eligibleUnknownPosition:2,eligibleFreshOutsideRadius:1});
    assert.ok(!JSON.stringify(r).includes(good));
    const diag=await readRegionalPointSupply(t.db,{...scope,service:'diag'},policy,'production');
    assert.equal(diag.counts?.nearbyVerifiedOnline,1);
    // A soft-deleted account cannot be counted as available, even if its
    // profile remains online and the user's status flag is still active.
    await t.db.query("update users set deleted_at=now() where id=$1",[good]);
    const deleted=await readRegionalPointSupply(t.db,scope,policy,'production');
    assert.deepEqual(deleted.counts,{nearbyVerifiedOnline:0,eligibleUnknownPosition:2,eligibleFreshOutsideRadius:1});
    await t.db.query("update users set deleted_at=null where id=$1",[good]);
    assert.deepEqual((await readRegionalPointSupply(t.db,scope,policy,'production')).counts,r.counts);
    await t.db.query("update users set roles=array_remove(roles,'master') where id=$1",[good]);
    assert.deepEqual((await readRegionalPointSupply(t.db,scope,policy,'production')).counts,
      {nearbyVerifiedOnline:0,eligibleUnknownPosition:2,eligibleFreshOutsideRadius:1});
    await t.db.query("update users set roles=array_append(roles,'master') where id=$1",[good]);
    assert.deepEqual((await readRegionalPointSupply(t.db,scope,policy,'production')).counts,r.counts);
  }finally{await t.close();}
});
test('tow observation requires live tow role rather than stale tow profile',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const worker=await t.login('+79996663680','tow');
    await t.db.query(`insert into performer_profiles(user_id,kind,specialties,verification,line_status,lat,lng,location_at)
      values($1,'tow',array['tow'],'approved','online',59.934,30.315,now())
      on conflict(user_id) do update set verification='approved',line_status='online',
        lat=excluded.lat,lng=excluded.lng,location_at=excluded.location_at,paused=false`,[worker.id]);
    const towScope={...scope,service:'tow' as const};
    const read=()=>readRegionalPointSupply(t.db,towScope,policy,'production');
    assert.equal((await read()).counts?.nearbyVerifiedOnline,1);
    await t.db.query("update users set roles=array_remove(roles,'tow') where id=$1",[worker.id]);
    assert.deepEqual((await read()).counts,{nearbyVerifiedOnline:0,eligibleUnknownPosition:0,eligibleFreshOutsideRadius:0});
    await t.db.query("update users set roles=array_append(roles,'tow') where id=$1",[worker.id]);
    assert.equal((await read()).counts?.nearbyVerifiedOnline,1);
  }finally{await t.close();}
});
test('unknown environment and invalid policy never query; cap does not publish a truncated count',async()=>{
  let calls=0;
  const db={query:async()=>{calls++;return Array.from({length:5001},()=>({observed_at:new Date(),profile:null}));},one:async()=>null} as unknown as Queryable;
  await assert.rejects(readRegionalPointSupply(db,scope,{...policy,maxLocationAgeMs:0},'production'));
  assert.equal((await readRegionalPointSupply(db,scope,policy,'sandbox')).counts,null);
  assert.equal(calls,0);
  assert.equal((await readRegionalPointSupply(db,scope,policy,'production')).reason,'cohort_limit');
  assert.equal(calls,1);
});
test('empty cohort is an observed zero only at the specified point, not proof of regional shortage',async()=>{
  const db={query:async()=>[{observed_at:new Date('2026-11-29T12:00:00Z'),profile:null}],one:async()=>null} as unknown as Queryable;
  const r=await readRegionalPointSupply(db,scope,policy,'production');
  assert.equal(r.coverage,'partial');
  assert.deepEqual(r.counts,{nearbyVerifiedOnline:0,eligibleUnknownPosition:0,eligibleFreshOutsideRadius:0});
});
