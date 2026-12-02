import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok,type T} from './helpers.ts';

type Account={id:string;token:string};
const root='/api/fleet/staff';
async function organization(t:T,a:Account){
 const org=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values ($1) returning id',[a.id]))!.id;
 await t.db.query("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values ($1,$2,'owner',$2)",[org,a.id]);
 return root+'/organizations/'+org;
}
const call=(t:T,actor:Account,method:string,path:string,body?:unknown)=>t.api(method,path,body,actor.token);
const refuse=(r:{status:number})=>assert.ok(r.status>=400&&r.status<500,'expected controlled client denial, got '+r.status);
const membershipCount=async(t:T,actor:Account)=>(await t.db.one<{n:number}>('select count(*)::int as n from fleet_organization_memberships where user_id=$1',[actor.id]))!.n;

test('mounted staff API: expiration, owner revocation, stale cross-employer invitation and replay boundaries',{timeout:60000},async()=>{
 const t=await setup({fleetStaffPilotEnabled:true});
 try{
   assert.equal(t.db.driver,'pg');
   const a=await t.login('+79996664701'),b=await t.login('+79996664702');
   const phone='+79996664703',m=await t.login(phone,'driver');
   const pa=await organization(t,a),pb=await organization(t,b);
   const invite=(owner:Account,path:string)=>call(t,owner,'POST',path+'/invite',{phone}).then(ok);
   const accept=(id:string)=>call(t,m,'POST',root+'/invitations/'+id+'/accept',{});
   const discovery=()=>call(t,m,'GET',root).then(ok);
   const revoked=await invite(a,pa);
   refuse(await call(t,b,'POST',pb+'/invitations/'+revoked.id+'/revoke',{}));
   assert.ok((await discovery()).invitations.some((x:{id:string})=>x.id===revoked.id));
   ok(await call(t,a,'POST',pa+'/invitations/'+revoked.id+'/revoke',{}));
   refuse(await accept(revoked.id));
   assert.equal((await discovery()).invitations.length,0);
   const expired=await invite(a,pa);
   // Isolated fixture only: use PostgreSQL clock, not the app's mock clock.
   await t.db.query("update fleet_organization_invitations set created_at=clock_timestamp()-interval '2 hours',expires_at=clock_timestamp()-interval '1 hour' where id=$1",[expired.id]);
   refuse(await accept(expired.id));
   assert.equal((await discovery()).invitations.length,0);
   assert.equal(await membershipCount(t,m),0);
   const earlierB=await invite(b,pb),currentA=await invite(a,pa);
   const first=ok(await accept(currentA.id));
   const replay=await accept(currentA.id);
   // Current registry permits idempotent ACK, never another membership.
   if(replay.status===200)assert.equal(replay.body.membershipId,first.membershipId);else refuse(replay);
   assert.equal(await membershipCount(t,m),1);
   refuse(await accept(earlierB.id));
   ok(await call(t,m,'POST',pa+'/members/'+first.membershipId+'/end',{reason:'Переход в другой автопарк'}));
   refuse(await accept(currentA.id));
   refuse(await accept(earlierB.id));
   assert.deepEqual((await discovery()).contexts,[]);
   assert.deepEqual((await discovery()).invitations,[]);
   const newB=await invite(b,pb),second=ok(await accept(newB.id));
   assert.notEqual(second.membershipId,first.membershipId);
   assert.equal(await membershipCount(t,m),2);
   assert.equal((await discovery()).contexts[0].membershipId,second.membershipId);
   assert.deepEqual(await t.db.one('select roles,owner_id from users where id=$1',[m.id]),{roles:['driver'],owner_id:null});
   assert.ok(await t.db.one('select id from fleet_organization_memberships where id=$1 and ended_at is not null',[first.membershipId]));
 }finally{await t.close();}
});

test('mounted staff API: cross-organization grant revocation and transfer/return never revive technical access',{timeout:60000},async()=>{
 const t=await setup({fleetStaffPilotEnabled:true});
 try{
   assert.equal(t.db.driver,'pg');
   const a=await t.login('+79996664711'),b=await t.login('+79996664712');
   const phone='+79996664713',m=await t.login(phone,'driver');
   const pa=await organization(t,a),pb=await organization(t,b);
   const v=ok(await call(t,a,'POST','/api/vehicles',{brand:'Volvo',model:'FH',year:2021,plate:'А123АА178'}));
   const i=ok(await call(t,a,'POST',pa+'/invite',{phone}));
   const member=ok(await call(t,m,'POST',root+'/invitations/'+i.id+'/accept',{}));
   const grant=()=>call(t,a,'POST',pa+'/members/'+member.membershipId+'/vehicles',{vehicleId:v.id}).then(ok);
   const vehicles=()=>call(t,m,'GET',pa+'/vehicles').then(ok);
   const first=await grant();
   assert.deepEqual((await vehicles()).vehicles,[{id:v.id,brand:'Volvo',model:'FH',year:2021}]);
   refuse(await call(t,b,'POST',pb+'/grants/'+first.scopeId+'/revoke',{}));
   refuse(await call(t,m,'POST',pa+'/grants/'+first.scopeId+'/revoke',{}));
   assert.equal((await vehicles()).vehicles.length,1);
   ok(await call(t,a,'POST',pa+'/grants/'+first.scopeId+'/revoke',{}));
   assert.deepEqual((await vehicles()).vehicles,[]);
   const second=await grant();
   assert.notEqual(second.scopeId,first.scopeId);
   // Test-only transfer fixture: invokes the actual canonical invalidation
   // trigger without claiming that a production legal-transfer API exists.
   await t.db.query('update vehicles set owner_id=$1 where id=$2',[b.id,v.id]);
   assert.deepEqual((await vehicles()).vehicles,[]);
   await t.db.query('update vehicles set owner_id=$1 where id=$2',[a.id,v.id]);
   assert.deepEqual((await vehicles()).vehicles,[]);
   assert.ok(await t.db.one('select id from fleet_organization_vehicle_scopes where id=$1 and invalidated_at is not null',[second.scopeId]));
   const third=await grant();
   assert.notEqual(third.scopeId,second.scopeId);
   assert.equal((await vehicles()).vehicles[0].id,v.id);
   ok(await call(t,a,'POST',pa+'/members/'+member.membershipId+'/end',{reason:'Отзыв владельцем'}));
   refuse(await call(t,m,'GET',pa+'/vehicles'));
   refuse(await call(t,a,'POST',pa+'/members/'+member.membershipId+'/vehicles',{vehicleId:v.id}));
   assert.ok(await t.db.one('select id from fleet_organization_vehicle_scopes where id=$1 and revoked_at is not null',[first.scopeId]));
   assert.ok(await t.db.one('select id from fleet_organization_memberships where id=$1 and ended_at is not null',[member.membershipId]));
   assert.deepEqual(await t.db.one('select roles,owner_id from users where id=$1',[m.id]),{roles:['driver'],owner_id:null});
 }finally{await t.close();}
});
