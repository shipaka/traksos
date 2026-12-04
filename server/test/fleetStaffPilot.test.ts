import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('staff pilot: ordinary login, addressed invitation, real assigned vehicles, revoke and new employer',{timeout:60000},async()=>{
  const t=await setup({fleetStaffPilotEnabled:true});
  try{
    if(t.db.driver!=='pg')throw Error('Pilot requires PostgreSQL');
    const a=await t.login('+79996664601'),b=await t.login('+79996664602');
    const mechanic=await t.login('+79996664603','driver'),stranger=await t.login('+79996664604','driver');
    const root='/api/fleet/staff';
    const api=(method:string,path:string,actor:typeof a,body?:unknown)=>t.api(method,path,body,actor.token);
    const org=async(actor:typeof a)=>{
      const o=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values ($1) returning id',[actor.id]))!.id;
      await t.db.query("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values ($1,$2,'owner',$2)",[o,actor.id]);
      return root+'/organizations/'+o;
    };
    const pa=await org(a),pb=await org(b);
    const va=ok(await api('POST','/api/vehicles',a,{brand:'DAF',model:'XF',year:2020,plate:'А391АА178'}));
    const vb=ok(await api('POST','/api/vehicles',b,{brand:'MAN',model:'TGX'}));
    assert.equal((await api('GET',pa+'/vehicles',mechanic)).status,403);
    assert.equal((await api('GET',pa+'/manage',stranger)).status,403);
    assert.equal((await t.api('GET',root)).status,401);
    assert.equal(ok(await api('GET','/api/me',mechanic)).fleetStaffPilotEnabled,true);
    const invite=ok(await api('POST',pa+'/invite',a,{phone:'+79996664603'}));
    assert.equal((await api('POST',root+'/invitations/'+invite.id+'/accept',stranger,{})).status,404);
    assert.equal(ok(await api('GET',root,mechanic)).invitations[0].id,invite.id);
    assert.equal(ok(await api('GET',root,stranger)).invitations.length,0);
    const m=ok(await api('POST',root+'/invitations/'+invite.id+'/accept',mechanic,{}));
    assert.equal(ok(await api('GET',root,mechanic)).contexts[0].role,'mechanic');
    assert.deepEqual(ok(await api('GET',pa+'/vehicles',mechanic)).vehicles,[]);
    const member=pa+'/members/'+m.membershipId;
    assert.equal((await api('POST',member+'/vehicles',b,{vehicleId:va.id})).status,403);
    assert.notEqual((await api('POST',member+'/vehicles',a,{vehicleId:vb.id})).status,200);
    const history=pa+'/vehicles/'+va.id+'/history',overview=pa+'/vehicles/'+va.id+'/overview';
    assert.equal((await api('GET',overview,mechanic)).status,403);
    // No access before an explicit grant; no historic rows from before it.
    assert.equal((await api('GET',history,mechanic)).status,403);
    await t.db.query("insert into orders(client_id,created_by,vehicle_id,service,zone_id,status,created_at) values ($1,$1,$2,'electric','spb','completed',clock_timestamp()-interval '1 day')",[a.id,va.id]);
    const grant=ok(await api('POST',member+'/vehicles',a,{vehicleId:va.id}));
    await t.db.query("insert into orders(client_id,created_by,vehicle_id,service,zone_id,status,result,description,address,created_at) values ($1,$1,$2,'diag','spb','completed','solved','PRIVATE DESCRIPTION','PRIVATE ADDRESS',clock_timestamp())",[a.id,va.id]);
    await t.db.query("insert into orders(client_id,created_by,vehicle_id,service,zone_id,status,created_at) values ($1,$1,$2,'tow','spb','completed',clock_timestamp())",[b.id,va.id]);
    await t.db.query("insert into vehicle_service_requests(owner_id,requested_by,vehicle_id,kind,status,created_at) values ($1,$1,$2,'inspection','completed',clock_timestamp()),($1,$1,$2,'insurance','completed',clock_timestamp())",[a.id,va.id]);
    const recent=ok(await api('GET',history,mechanic));
    assert.deepEqual(recent.items.map((x:any)=>x.source).sort(),['inspection','order']);
    assert.equal(recent.items.find((x:any)=>x.source==='order').result,'solved');
    assert.deepEqual(Object.keys(recent.items[0]).sort(),['createdAt','id','number','result','service','source','status']);
    assert.equal(recent.nextCursor,null);
    const summary=ok(await api('GET',overview,mechanic));
    assert.equal(summary.scopeId,grant.scopeId);
    assert.deepEqual(summary.tasks,{assigned:0,inProgress:0,awaitingOwner:0,accepted:0,cancelled:0,nextDueOn:null});
    assert.equal(summary.history.orders,1);assert.equal(summary.history.inspections,1);
    assert.equal((await api('GET',overview,a)).status,403);
    assert.equal((await api('GET',overview,stranger)).status,403);
    assert.deepEqual(Object.keys(summary).sort(),['history','scopeId','tasks']);
    assert.equal((await api('GET',history,stranger)).status,403);
    assert.equal((await api('GET',history,a)).status,403);
    assert.notEqual((await api('GET',pa+'/vehicles/'+vb.id+'/history',mechanic)).status,200);
    assert.equal((await api('GET',history+'?after=invalid',mechanic)).status,400);
    // Stable keyset pagination: identical creation times across >50 records.
    await t.db.query("insert into orders(client_id,created_by,vehicle_id,service,zone_id,status,created_at) select $1,$1,$2,'diag','spb','searching',statement_timestamp() from generate_series(1,51)",[a.id,va.id]);
    const page=ok(await api('GET',history,mechanic));
    assert.equal(page.items.length,50);assert.ok(page.nextCursor);
    const rest=ok(await api('GET',history+'?after='+encodeURIComponent(page.nextCursor),mechanic));
    assert.equal(rest.items.length,3);assert.equal(rest.nextCursor,null);
    assert.equal(new Set([...page.items,...rest.items].map((x:any)=>x.source+':'+x.id)).size,53);
    assert.deepEqual(ok(await api('GET',pa+'/vehicles',mechanic)).vehicles,[{id:va.id,brand:'DAF',model:'XF',year:2020,scopeId:grant.scopeId}]);
    assert.equal(ok(await api('GET',overview,mechanic)).history.orders,52);
    assert.equal(ok(await api('GET',pa+'/manage',a)).grants[0].id,grant.scopeId);
    assert.equal((await api('GET',pb+'/vehicles',mechanic)).status,403);
    assert.equal((await api('GET',pa+'/manage',mechanic)).status,403);
    assert.notEqual((await api('GET','/api/fleet',mechanic)).status,200);
    ok(await api('POST',pa+'/grants/'+grant.scopeId+'/revoke',a,{}));
    assert.equal((await api('GET',history,mechanic)).status,403);
    assert.equal((await api('GET',overview,mechanic)).status,403);
    const renewed=ok(await api('POST',member+'/vehicles',a,{vehicleId:va.id}));
    const newSummary=ok(await api('GET',overview,mechanic));
    assert.equal(newSummary.scopeId,renewed.scopeId);assert.notEqual(newSummary.scopeId,grant.scopeId);
    assert.deepEqual(newSummary.history,{orders:0,inspections:0,latestAt:null});
    assert.deepEqual(ok(await api('GET',history,mechanic)).items,[]);
    ok(await api('POST',member+'/end',a,{reason:'Увольнение'}));
    assert.equal((await api('GET',history,mechanic)).status,403);
    assert.equal((await api('GET',pa+'/vehicles',mechanic)).status,403);
    assert.equal(ok(await api('GET',root,mechanic)).contexts.length,0);
    assert.notEqual((await api('POST',root+'/invitations/'+invite.id+'/accept',mechanic,{})).status,200);
    const next=ok(await api('POST',pb+'/invite',b,{phone:'+79996664603'}));
    const nextMember=ok(await api('POST',root+'/invitations/'+next.id+'/accept',mechanic,{}));
    ok(await api('POST',pb+'/members/'+nextMember.membershipId+'/vehicles',b,{vehicleId:vb.id}));
    assert.deepEqual(ok(await api('GET',pb+'/vehicles',mechanic)).vehicles.map((v:any)=>v.id),[vb.id]);
    assert.equal((await api('GET',pa+'/vehicles',mechanic)).status,403);
    assert.deepEqual(await t.db.one('select roles,owner_id from users where id=$1',[mechanic.id]),{roles:['driver'],owner_id:null});
    assert.ok(await t.db.one('select id from fleet_organization_memberships where id=$1 and ended_at is not null',[m.membershipId]));
  }finally{await t.close();}
});

test('staff pilot default off: discovery hidden, no privileged routes',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996664611');
    assert.equal(ok(await t.api('GET','/api/me',undefined,a.token)).fleetStaffPilotEnabled,undefined);
    assert.deepEqual(ok(await t.api('GET','/api/fleet/staff',undefined,a.token)),{enabled:false,contexts:[],invitations:[]});
    assert.equal((await t.api('POST','/api/fleet/staff/invitations/00000000-0000-0000-0000-000000000001/accept',{},a.token)).status,404);
  }finally{await t.close();}
});
