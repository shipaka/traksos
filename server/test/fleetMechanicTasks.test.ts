import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';
test('fleet mechanic task pilot: grant bound, owner assigns and confirms, mechanic starts and reports',{timeout:60000},async()=>{
 const t=await setup({fleetStaffPilotEnabled:true});
 try{
  const owner=await t.login('+79996665471'),mechanic=await t.login('+79996665472','driver'),stranger=await t.login('+79996665473');
  const root='/api/fleet/staff';
  const org=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values($1) returning id',[owner.id]))!.id;
  await t.db.query("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values($1,$2,'owner',$2)",[org,owner.id]);
  const car=ok(await t.api('POST','/api/vehicles',{brand:'MAN',model:'TGX'},owner.token));
  const p=root+'/organizations/'+org;
  const invitation=ok(await t.api('POST',p+'/invite',{phone:'+79996665472'},owner.token));
  const member=ok(await t.api('POST',root+'/invitations/'+invitation.id+'/accept',{},mechanic.token));
  const mechanicPath=p+'/vehicles/'+car.id+'/tasks';
  assert.equal((await t.api('GET',mechanicPath,undefined,mechanic.token)).status,403);
  const grant=ok(await t.api('POST',p+'/members/'+member.membershipId+'/vehicles',{vehicleId:car.id},owner.token));
  const ownerPath=p+'/grants/'+grant.scopeId+'/tasks';
  const create={requestId:randomUUID(),title:'Проверить пневмосистему',instructions:'Зафиксировать результат',dueOn:null};
  assert.equal((await t.api('POST',ownerPath,create,mechanic.token)).status,403);
  const row=ok(await t.api('POST',ownerPath,create,owner.token));
  assert.equal(ok(await t.api('POST',ownerPath,create,owner.token)).id,row.id);
  assert.equal((await t.api('POST',ownerPath,{...create,title:'Другое'},owner.token)).status,409);
  assert.equal((await t.api('GET',mechanicPath,undefined,stranger.token)).status,403);
  assert.equal(ok(await t.api('GET',mechanicPath,undefined,mechanic.token)).items[0].state,'assigned');
  const act=(path:string,token:string,action:string,expectedVersion:number,note='',requestId=randomUUID())=>t.api('POST',path+'/'+row.id+'/action',{action,expectedVersion,note,requestId},token);
  assert.equal((await act(mechanicPath,mechanic.token,'accept',1)).status,403);
  assert.equal((await act(ownerPath,owner.token,'start',1)).status,403);
  assert.equal((await act(mechanicPath,mechanic.token,'report',1,'Готово')).status,409);
  const key=randomUUID();
  assert.equal(ok(await act(mechanicPath,mechanic.token,'start',1,'',key)).version,2);
  assert.equal(ok(await act(mechanicPath,mechanic.token,'start',1,'',key)).replayed,true);
  assert.equal((await act(mechanicPath,mechanic.token,'report',2)).status,400);
  assert.equal(ok(await act(mechanicPath,mechanic.token,'report',2,'Проверено')).state,'reported_done');
  assert.equal((await act(ownerPath,owner.token,'accept',2)).status,409);
  assert.equal(ok(await act(ownerPath,owner.token,'return',3,'Уточнить результат')).state,'in_progress');
  assert.equal(ok(await act(mechanicPath,mechanic.token,'report',4,'Уточнено')).state,'reported_done');
  assert.equal(ok(await act(ownerPath,owner.token,'accept',5)).state,'accepted');
  assert.equal((await act(ownerPath,owner.token,'cancel',6,'Отмена')).status,409);
  assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from fleet_mechanic_task_events where task_id=$1',[row.id]))?.n,6);
  ok(await t.api('POST',p+'/grants/'+grant.scopeId+'/revoke',{},owner.token));
  assert.equal((await t.api('GET',mechanicPath,undefined,mechanic.token)).status,403);
  const next=ok(await t.api('POST',p+'/members/'+member.membershipId+'/vehicles',{vehicleId:car.id},owner.token));
  assert.notEqual(next.scopeId,grant.scopeId);
  assert.deepEqual(ok(await t.api('GET',mechanicPath,undefined,mechanic.token)).items,[]);
  assert.equal((await act(mechanicPath,mechanic.token,'start',1)).status,404);
 }finally{await t.close();}
});
test('fleet mechanic task routes disabled outside explicit pilot',{timeout:60000},async()=>{
 const t=await setup();
 try{
  const actor=await t.login('+79996665474');
  const id=randomUUID();
  assert.equal((await t.api('GET','/api/fleet/staff/organizations/'+id+'/vehicles/'+id+'/tasks',undefined,actor.token)).status,404);
 }finally{await t.close();}
});
