import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type {AddressInfo} from 'node:net';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {setup,ok,TEST_DB} from './helpers.ts';
import {createApp} from '../src/app.ts';
import {createIsolatedMechanicReadiness} from '../src/services/orderContactMechanicReadiness.ts';
import type {MechanicCaps} from '../src/services/orderContactMechanicService.ts';
const phone=(n:number)=>'+79995555'+String(n).padStart(3,'0');
const mechanic=(id:string)=>'/api/orders/'+id+'/contact-mechanic';
const driverPath=(id:string)=>'/api/orders/'+id+'/contact-driver';
const inbox='/api/me/contact-mechanic-invitations';
const file=(name:string)=>readFile(new URL('../../docs/sql/'+name,import.meta.url),'utf8');
const max={global:500,actor:100,session:100,actor_order:100};
const caps:MechanicCaps={mechanic_read:max,mechanic_change:max,mechanic_withdraw:max,mechanic_inbox:max};
const hashSource=(sql:string)=>{
  const source=/AS \$guard\$([\s\S]*?)\$guard\$;/i.exec(sql)?.[1];
  assert.ok(source);return createHash('sha256').update(source).digest('hex');
};

test('real disposable HTTP mechanic contact: membership and vehicle scope, two candidates, driver independence, revoke, regrant and no general access',
  {timeout:120000},async()=>{
  const target=decodeURIComponent(new URL(TEST_DB).pathname.slice(1));assert.match(target,/(?:^|_)(?:test|pilot)(?:_|$)/);
  const t=await setup({fleetStaffPilotEnabled:true});let server:http.Server|undefined;
  try{
    assert.equal(t.db.driver,'pg');
    const owner=await t.login(phone(1)),other=await t.login(phone(2));
    const a=await t.login(phone(3),'driver'),b=await t.login(phone(4),'driver');
    const driver=await t.login(phone(5),'driver'),master=await t.login(phone(6),'master');
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',year:2020},owner.token));
    const foreignCar=ok(await t.api('POST','/api/vehicles',{brand:'MAN',model:'TGX'},other.token));
    const qr=ok(await t.api('GET','/api/fleet',undefined,owner.token)).cars.find((v:any)=>v.id===car.id).qrCode;
    ok(await t.api('POST','/api/qr/'+qr+'/join',{},driver.token));
    const org=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values($1) returning id',[owner.id]))!.id;
    await t.db.query("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values($1,$2,'owner',$2)",[org,owner.id]);
    const root='/api/fleet/staff',manage=root+'/organizations/'+org;
    const invite=async(person:typeof a,n:number)=>{
      const i=ok(await t.api('POST',manage+'/invite',{phone:phone(n)},owner.token));
      return ok(await t.api('POST',root+'/invitations/'+i.id+'/accept',{},person.token)).membershipId as string;
    };
    const ma=await invite(a,3),mb=await invite(b,4);
    const grantA=ok(await t.api('POST',manage+'/members/'+ma+'/vehicles',{vehicleId:car.id},owner.token)).scopeId;
    assert.notEqual((await t.api('POST',manage+'/members/'+mb+'/vehicles',{vehicleId:foreignCar.id},owner.token)).status,200);
    const create=async(vehicleId:string,token:string)=>{
      const x=ok(await t.api('POST','/api/orders',{service:'electric',isSos:true,problem:'no_start',description:'Тестовая неисправность',
        zoneId:'spb',regionId:'spb',vehicleId,address:'Санкт-Петербург, стоянка у КАД',lat:59.95,lng:30.35},token));
      await t.db.query("update orders set status='accepted',performer_id=$2 where id=$1",[x.order.id,master.id]);return x.order.id as string;
    };
    const order=await create(car.id,owner.token),foreign=await create(foreignCar.id,other.token);
    await t.db.query("update sessions set expires_at=clock_timestamp()+interval '1 hour'");
    assert.equal((await t.api('GET',mechanic(order),undefined,owner.token)).status,404);
    assert.equal(ok(await t.api('GET','/api/me',undefined,owner.token)).orderContactMechanicPilotEnabled,undefined);

    const generation=await file('order_contact_epoch_candidate.sql'),mechanicGeneration=await file('order_contact_mechanic_epoch_candidate.sql');
    for(const sql of [await file('order_contact_events_candidate.sql'),generation,await file('order_contact_driver_budget_candidate.sql'),
      await file('order_contact_driver_inbox_candidate.sql'),await file('order_contact_pilot_marker_candidate.sql'),
      mechanicGeneration,await file('order_contact_mechanic_inbox_candidate.sql')])await t.db.exec(sql);
    const runId=randomBytes(32).toString('hex');
    await t.db.query('insert into public.order_contact_pilot_marker(singleton,run_id) values(true,$1)',[runId]);
    const evidence={databaseName:target,runId,guardSourceSha256:hashSource(generation),mechanicGuardSourceSha256:hashSource(mechanicGeneration)};
    const gate=createIsolatedMechanicReadiness(evidence);assert.equal(await t.db.tx(gate),true);
    const key=randomBytes(32);
    const app=createApp({db:t.db,sms:t.sms,push:t.push,payments:t.payments,now:()=>new Date(),fleetStaffPilotEnabled:true,
      orderContactDriverPilot:{evidence,caps:{read:max,change:max,withdraw:max},inboxCaps:{global:500,actor:100,session:100},identityKey:key},
      orderContactMechanicPilot:{evidence,caps,identityKey:key}});
    server=http.createServer((req,res)=>void app.handle(req,res));
    await new Promise<void>(resolve=>server!.listen(0,'127.0.0.1',resolve));
    const url='http://127.0.0.1:'+(server.address() as AddressInfo).port;
    async function call(method:string,p:string,token?:string,body?:unknown,raw?:string){
      const r=await fetch(url+p,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
        body:raw!==undefined?raw:body===undefined?undefined:JSON.stringify(body)});
      assert.match(r.headers.get('cache-control')??'',/no-store/);
      return {status:r.status,body:await r.json()};
    }
    const get=(p:string,token:string)=>call('GET',p,token),post=(p:string,token:string,body:unknown)=>call('POST',p,token,body);
    assert.equal(ok(await get('/api/me',a.token)).orderContactMechanicPilotEnabled,true);
    assert.equal(ok(await get('/api/me',driver.token)).orderContactMechanicPilotEnabled,undefined);
    assert.equal((await call('GET',mechanic(order))).status,401);
    assert.equal((await get(mechanic(order),other.token)).status,404);
    assert.equal((await get(mechanic(foreign),owner.token)).status,404);
    assert.equal((await get(mechanic(order),driver.token)).status,404);
    assert.deepEqual(ok(await get(inbox,a.token)),{items:[]});

    const initial=ok(await get(mechanic(order),owner.token));
    assert.deepEqual(initial.candidates.map((c:any)=>c.contactId),[a.id]);
    const grantB=ok(await post(manage+'/members/'+mb+'/vehicles',owner.token,{vehicleId:car.id})).scopeId;
    assert.ok(grantB);
    const both=ok(await get(mechanic(order),owner.token));
    assert.notEqual(both.scopeEpoch,initial.scopeEpoch);
    assert.deepEqual(both.candidates.map((c:any)=>c.contactId).sort(),[a.id,b.id].sort());

    const d=ok(await get(driverPath(order),owner.token));
    const driverProposal={orderId:order,scopeEpoch:d.scopeEpoch,contactId:driver.id,role:'driver',action:'propose',
      assignmentId:randomUUID(),requestId:randomUUID(),expectedRevision:0,expiresAt:Date.now()+3600000};
    ok(await post(driverPath(order),owner.token,driverProposal));
    const proposal={orderId:order,scopeEpoch:both.scopeEpoch,contactId:a.id,role:'mechanic',action:'propose',
      assignmentId:randomUUID(),requestId:randomUUID(),expectedRevision:0,expiresAt:Date.now()+3600000};
    assert.equal((await post(mechanic(order),owner.token,{...proposal,role:'payer'})).status,404);
    assert.equal((await call('POST',mechanic(order),owner.token,undefined,
      JSON.stringify(proposal).replace('"action":"propose"','"action":"propose","action":"accept"'))).status,400);
    const race=await Promise.all([post(mechanic(order),owner.token,proposal),post(mechanic(order),owner.token,
      {...proposal,contactId:b.id,assignmentId:randomUUID(),requestId:randomUUID()})]);
    assert.deepEqual(race.map(r=>r.status).sort((x,y)=>x-y),[200,409]);
    const selected=ok(await get(mechanic(order),owner.token));
    const chosen=selected.contactId===a.id?a:b,unselected=chosen.id===a.id?b:a;
    assert.equal(selected.state,'pending');
    const invited=ok(await get(inbox,chosen.token));
    assert.equal(invited.items.length,1);assert.equal(invited.items[0].view.contactId,chosen.id);
    assert.deepEqual(invited.items[0].view.candidates,[]);
    assert.deepEqual(ok(await get(inbox,unselected.token)),{items:[]});
    assert.equal((await get(mechanic(order),unselected.token)).status,404);
    const accept={orderId:order,scopeEpoch:selected.scopeEpoch,contactId:chosen.id,role:'mechanic',action:'accept',
      assignmentId:selected.assignmentId,requestId:randomUUID(),expectedRevision:1};
    assert.equal((await post(mechanic(order),unselected.token,accept)).status,503);
    const accepted=ok(await post(mechanic(order),chosen.token,accept));
    assert.equal(accepted.recordedRevision,2);assert.deepEqual(ok(await post(mechanic(order),chosen.token,accept)),accepted);
    assert.equal(ok(await get(mechanic(order),owner.token)).state,'accepted');
    assert.equal(ok(await get(driverPath(order),owner.token)).state,'pending','independent role slot');
    for(const suffix of ['','/messages','/payments','/photos'])
      assert.equal((await get('/api/orders/'+order+suffix,chosen.token)).status,403);
    const revoke={...accept,action:'revoke',requestId:randomUUID(),expectedRevision:2};
    const receipt=ok(await post(mechanic(order),chosen.token,revoke));
    assert.deepEqual(ok(await post(mechanic(order),chosen.token,revoke)),receipt);
    assert.deepEqual(ok(await get(inbox,chosen.token)),{items:[]});
    assert.equal(ok(await get(mechanic(order),owner.token)).state,'empty');

    // Use current membership grant revocation and explicit regrant, not a
    // new contact registry or a changed personal account.
    const next=ok(await get(mechanic(order),owner.token));
    const again={...proposal,scopeEpoch:next.scopeEpoch,assignmentId:randomUUID(),requestId:randomUUID()};
    ok(await post(mechanic(order),owner.token,again));
    ok(await post(manage+'/grants/'+grantA+'/revoke',owner.token,{}));
    assert.equal((await get(mechanic(order),a.token)).status,404);
    const freshGrant=ok(await post(manage+'/members/'+ma+'/vehicles',owner.token,{vehicleId:car.id})).scopeId;
    assert.notEqual(freshGrant,grantA);
    const after=ok(await get(mechanic(order),owner.token));
    assert.notEqual(after.scopeEpoch,next.scopeEpoch);assert.equal(after.state,'empty');
    assert.deepEqual(ok(await get(inbox,a.token)),{items:[]});
    assert.notEqual((await post(mechanic(order),owner.token,again)).status,200);
    assert.equal(ok(await get(driverPath(order),owner.token)).state,'pending');
    assert.deepEqual(await t.db.one('select roles,owner_id from users where id=$1',[a.id]),{roles:['driver'],owner_id:null});
    await t.db.exec('alter table public.fleet_organization_vehicle_scopes disable trigger z_contact_mechanic_generation');
    assert.equal(await t.db.tx(gate),false);
    assert.equal((await get(mechanic(order),owner.token)).status,404);
    assert.equal(ok(await get(driverPath(order),owner.token)).state,'pending','mechanic gate failure does not grant or change driver scope');
  }finally{
    if(server)await new Promise<void>(resolve=>{server!.close(()=>resolve());server!.closeAllConnections();});
    await t.close();
  }
});
