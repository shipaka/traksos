import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {FleetDefectDeadlineGrantProvider,FleetDefectDeadlineGrantStore} from '../src/services/fleetDefectDeadlineGrantStore.ts';
import {bindDefectDeadlineSession} from '../src/services/fleetDefectDeadlineSession.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:id(2),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const bound=bindDefectDeadlineSession(actor,'Bearer '+'A'.repeat(43));
const c={actorId:actor.id,organizationId:id(1),audience:'owner' as const,membershipId:id(3),ownerMembershipId:id(3),ownerId:actor.id,
  vehicles:[{vehicleId:id(4),scopeId:null}]};
const header={id:id(5),organization_id:c.organizationId,membership_id:c.membershipId,owner_membership_id:c.ownerMembershipId,
  actor_id:c.actorId,owner_id:c.ownerId,audience:c.audience};
const rows=[{vehicle_id:id(4),scope_id:null}];
const q=(h:unknown=header,v:unknown=rows)=>({async one(){return h;},async query(){return v;}} as Queryable);
const status=(n:number)=>(e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===n;
test('exact explicit grant yields scoped generation, not implicit vehicle access',async()=>{
  const p=new FleetDefectDeadlineGrantProvider();
  assert.equal(await p.read(q(null),actor,c),null);
  const proof=await p.read(q(),actor,c);
  assert.equal(proof?.grantEpoch,header.id);assert.equal(proof?.vehicles[0].ownershipEpoch,header.id);
  assert.equal(proof?.vehicles[0].defectReadEpoch,header.id);
});
test('foreign membership/owner/audience or partial, duplicate, foreign vehicle denied',async()=>{
  const p=new FleetDefectDeadlineGrantProvider();
  for(const h of [{...header,membership_id:id(9)},{...header,owner_id:id(9)},{...header,audience:'mechanic'}])
    assert.equal(await p.read(q(h),actor,c),null);
  for(const v of [[],[...rows,...rows],[{vehicle_id:id(9),scope_id:null}],[{vehicle_id:id(4),scope_id:id(9)}]])
    assert.equal(await p.read(q(header,v),actor,c),null);
});
test('new grant generation differs after reissue',async()=>{
  const p=new FleetDefectDeadlineGrantProvider();
  const a=await p.read(q(),actor,c),b=await p.read(q({...header,id:id(6)}),actor,c);
  assert.notEqual(a?.grantEpoch,b?.grantEpoch);
});
function writer(current:string|null=null,allow=true){
  const calls:string[]=[];
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    return fn({async one(sql:string){
      calls.push(sql);
      if(sql.includes('from fleet_organizations where'))return {id:c.organizationId};
      if(sql.includes('select user_id,member_role'))return {user_id:actor.id,member_role:'owner'};
      if(sql.includes('with access as'))return c;
      if(sql.includes('from sessions'))return {expiry:'2027-01-01 00:00:00+00'};
      if(sql.includes("member_role='owner'"))return {id:c.membershipId};
      if(sql.includes('from fleet_defect_read_grants g'))return {id:header.id,owner_id:actor.id,ended_at:null};
      if(sql.includes('from fleet_defect_read_grants'))return current?{id:current}:null;
      if(sql.includes('update fleet_defect_read_grants'))return {id:current};
      throw Error('unexpected one '+sql);
    },async query(sql:string){
      calls.push(sql);
      if(sql.includes('from vehicles'))return [{id:id(4)}];
      if(sql.includes('from users'))return [{...actor,deleted_at:null,delete_requested_at:null,admin_preview_until:null}];
      if(sql.includes('insert into fleet_defect_read_grant')||sql.includes('update fleet_defect_read_grants'))return [];
      throw Error('unexpected query '+sql);
    }} as Queryable);
  }} as Db;
  const store=new FleetDefectDeadlineGrantStore(db,{async approve(_q,a){assert.equal('defectSessionHash' in a,false);return allow;}});
  return {store,db,calls};
}
const req={organizationId:c.organizationId,membershipId:c.membershipId,expectedGrantId:null};
test('explicit issuance writes exact grant and child only after approval',async()=>{
  const f=writer(),r=await f.store.issue(bound,req);
  assert.equal(r.vehicleCount,1);assert.match(r.grantId,/^[a-f0-9-]{36}$/);
  assert.ok(f.calls.some(s=>s.includes('insert into fleet_defect_read_grant_vehicles')));
  assert.ok(f.calls.some(s=>s.includes('from sessions')&&s.includes('for share')));
});
test('missing approval, denied approval and stale revision do not insert',async()=>{
  const f=writer(null,false);
  await assert.rejects(new FleetDefectDeadlineGrantStore(f.db).issue(bound,req),status(403));
  await assert.rejects(f.store.issue(bound,req),status(403));
  assert.equal(f.calls.some(s=>s.includes('insert into')),false);
  const stale=writer(header.id);await assert.rejects(stale.store.issue(bound,req),status(409));
  assert.equal(stale.calls.some(s=>s.includes('insert into')),false);
});
test('replacement retires old generation and exact revoke cannot reactivate it',async()=>{
  const f=writer(header.id),r=await f.store.issue(bound,{...req,expectedGrantId:header.id});
  assert.notEqual(r.grantId,header.id);
  assert.ok(f.calls.findIndex(s=>s.includes("end_reason='replaced'"))<f.calls.findIndex(s=>s.includes('insert into fleet_defect_read_grants')));
  assert.deepEqual(await f.store.revoke(bound,{organizationId:c.organizationId,grantId:header.id}),{grantId:header.id,revoked:true});
  assert.ok(f.calls.some(s=>s.includes("end_reason='revoked'")));
});
