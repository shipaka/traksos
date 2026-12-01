import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {withFleetReplacementSession} from '../src/services/fleetReplacementSession.ts';
import {HttpError,type AuthUser} from '../src/http/router.ts';
import {sha256} from '../src/util.ts';

const forbidden=(e:unknown)=>e instanceof HttpError&&e.status===403;
test('exact bearer is required; another active session cannot preserve revoked request',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996541041'),b=await t.login('+79996541042');
    const actor=(await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[a.id]))!;
    const vehicleId=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token)).id as string;
    const header='Bearer '+a.token;
    let reads=0;
    const read=async()=>{reads++;return {vehicleId};};
    await assert.rejects(withFleetReplacementSession(t.db,actor,undefined,read),forbidden);
    await assert.rejects(withFleetReplacementSession(t.db,actor,'Bearer '+b.token,read),forbidden);
    assert.equal(reads,0);
    assert.deepEqual(await withFleetReplacementSession(t.db,actor,header,read,x=>x.vehicleId),{vehicleId});
    // A second independently valid session exists, but does not authorize
    // disclosure for a revoked first session.
    const other='fixture-secondary-session';
    await t.db.query('insert into sessions(token_hash,user_id,expires_at) values ($1,$2,now()+interval \'1 day\')',[sha256(other),a.id]);
    await assert.rejects(withFleetReplacementSession(t.db,actor,header,async()=>{
      await t.db.query('delete from sessions where token_hash=$1',[sha256(a.token)]);
      return {vehicleId};
    },x=>x.vehicleId),forbidden);
    assert.deepEqual(await withFleetReplacementSession(t.db,actor,'Bearer '+other,read,x=>x.vehicleId),{vehicleId});
  }finally{await t.close();}
});

test('ownership transfer or expiry during read suppresses result',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996541043'),b=await t.login('+79996541044');
    const actor=(await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[a.id]))!;
    const vehicleId=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token)).id as string;
    const header='Bearer '+a.token;
    await assert.rejects(withFleetReplacementSession(t.db,actor,header,async()=>{
      await t.db.query('update vehicles set owner_id=$1 where id=$2',[b.id,vehicleId]);
      return {vehicleId};
    },x=>x.vehicleId),forbidden);
    await assert.rejects(withFleetReplacementSession(t.db,actor,header,async()=>{
      await t.db.query("update sessions set expires_at=now()-interval '1 second' where token_hash=$1",[sha256(a.token)]);
      return {enabled:true};
    }),forbidden);
  }finally{await t.close();}
});

test('role changes during capability read suppress stale authorization',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996541045');
    const actor=(await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[a.id]))!;
    await assert.rejects(withFleetReplacementSession(t.db,actor,'Bearer '+a.token,async()=>{
      await t.db.query("update users set roles=array['client','driver']::text[] where id=$1",[a.id]);
      return {enabled:true};
    }),forbidden);
  }finally{await t.close();}
});
