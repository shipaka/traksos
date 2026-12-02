import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type {AddressInfo} from 'node:net';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {setup,ok,TEST_DB} from './helpers.ts';
import {createApp} from '../src/app.ts';
import {createIsolatedContactReadiness} from '../src/services/orderContactPilotReadiness.ts';
import {createOrderContactDriverBudget,type ContactBudgetCaps} from '../src/services/orderContactDriverBudget.ts';
import {sha256} from '../src/util.ts';

const inbox='/api/me/contact-driver-invitations';
const path=(order:string)=>'/api/orders/'+order+'/contact-driver';
const file=(name:string)=>readFile(new URL('../../docs/sql/'+name,import.meta.url),'utf8');
const max={global:500,actor:100,session:100,actor_order:100};
const caps:ContactBudgetCaps={read:max,change:max,withdraw:max};
const phone=(n:number)=>'+79996666'+String(n).padStart(3,'0');

test('disposable PG vertical: default-off, owner/driver invitation lifecycle, strict ingress, no full-order grant, transfer and deployment fences',
  {timeout:90000},async()=>{
  // The existing helper resets its TEST_DB. Refuse even to call it for a
  // production-looking target, and never run this fixture against the VPS.
  const target=decodeURIComponent(new URL(TEST_DB).pathname.slice(1));
  assert.match(target,/(?:^|_)(?:test|pilot)(?:_|$)/);
  const t=await setup();
  let server:http.Server|undefined;
  try{
    assert.equal(t.db.driver,'pg','pilot requires real PostgreSQL');
    const owner=await t.login(phone(1)),other=await t.login(phone(2));
    const driver=await t.login(phone(3),'driver'),replacement=await t.login(phone(4),'driver');
    const master=await t.login(phone(5),'master');
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',year:2020},owner.token));
    const foreignCar=ok(await t.api('POST','/api/vehicles',{brand:'MAN',model:'TGX',year:2021},other.token));
    const qr=ok(await t.api('GET','/api/fleet',undefined,owner.token)).cars.find((v:any)=>v.id===car.id).qrCode;
    assert.ok(qr);
    ok(await t.api('POST','/api/qr/'+qr+'/join',{},driver.token));
    const createOrder=async(vehicleId:string,token:string)=>{
      const r=ok(await t.api('POST','/api/orders',{service:'electric',isSos:true,problem:'no_start',
        description:'Тестовая неисправность',zoneId:'spb',regionId:'spb',vehicleId,
        address:'Санкт-Петербург, тестовая стоянка у КАД',lat:59.95,lng:30.35},token));
      await t.db.query("update orders set status='accepted',performer_id=$2 where id=$1",[r.order.id,master.id]);
      return r.order.id as string;
    };
    const order=await createOrder(car.id,owner.token),foreign=await createOrder(foreignCar.id,other.token);
    // All sessions use actual DB time in this isolated fixture.
    await t.db.query("update sessions set expires_at=clock_timestamp()+interval '1 hour'");
    assert.equal((await t.api('GET',path(order),undefined,owner.token)).status,404);
    assert.equal((await t.api('GET',inbox,undefined,driver.token)).status,404);
    assert.equal(ok(await t.api('GET','/api/me',undefined,owner.token)).orderContactDriverPilotEnabled,undefined);

    const generationSql=await file('order_contact_epoch_candidate.sql');
    const expectedSource=/AS \$guard\$([\s\S]*?)\$guard\$;/i.exec(generationSql)?.[1];
    assert.ok(expectedSource);
    for(const sql of [await file('order_contact_events_candidate.sql'),generationSql,
      await file('order_contact_driver_budget_candidate.sql'),await file('order_contact_driver_inbox_candidate.sql'),
      await file('order_contact_pilot_marker_candidate.sql')])await t.db.exec(sql);
    const runId=randomBytes(32).toString('hex');
    await t.db.query('insert into public.order_contact_pilot_marker(singleton,run_id) values(true,$1)',[runId]);
    const evidence={databaseName:target,runId,guardSourceSha256:createHash('sha256').update(expectedSource).digest('hex')};
    const gate=createIsolatedContactReadiness(evidence);
    assert.equal(await t.db.tx(gate),true,'candidate DDL must pass actual readiness');
    const identityKey=randomBytes(32);
    const app=createApp({db:t.db,sms:t.sms,push:t.push,payments:t.payments,
      now:()=>new Date(),orderContactDriverPilot:{evidence,caps,inboxCaps:{global:500,actor:100,session:100},identityKey}});
    server=http.createServer((req,res)=>void app.handle(req,res));
    await new Promise<void>(resolve=>server!.listen(0,'127.0.0.1',resolve));
    const url='http://127.0.0.1:'+(server.address() as AddressInfo).port;
    async function call(method:string,p:string,token?:string,body?:unknown,raw?:string){
      const r=await fetch(url+p,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
        body:raw!==undefined?raw:body===undefined?undefined:JSON.stringify(body)});
      assert.match(r.headers.get('cache-control')??'',/no-store/);
      return {status:r.status,body:await r.json()};
    }
    const get=async(p:string,token:string)=>call('GET',p,token);
    const post=async(p:string,token:string,b:unknown)=>call('POST',p,token,b);
    assert.equal(ok(await get('/api/me',owner.token)).orderContactDriverPilotEnabled,true);
    assert.equal(ok(await get('/api/me',driver.token)).orderContactDriverPilotEnabled,true);
    assert.equal(ok(await get('/api/me',master.token)).orderContactDriverPilotEnabled,undefined);
    assert.equal((await call('GET',path(order))).status,401);
    assert.equal((await get(path(order),other.token)).status,404);
    assert.equal((await get(path(foreign),owner.token)).status,404);
    assert.equal((await get(inbox,owner.token)).status,404);
    assert.equal((await get(inbox,master.token)).status,404);
    assert.deepEqual(ok(await get(inbox,driver.token)),{items:[]});
    assert.equal((await get('/api/orders/'+order,driver.token)).status,403,
      'assigned driver did not create owner order; generic access remains denied');

    const empty=ok(await get(path(order),owner.token));
    assert.equal(empty.state,'empty');assert.equal(empty.contactId,driver.id);assert.equal(empty.canPropose,true);
    assert.equal((await get(path(order),driver.token)).status,404);
    const proposal={orderId:order,scopeEpoch:empty.scopeEpoch,contactId:driver.id,role:'driver',
      action:'propose',assignmentId:randomUUID(),requestId:randomUUID(),expectedRevision:0,expiresAt:Date.now()+3600000};
    assert.equal((await call('POST',path(order),owner.token,undefined,
      JSON.stringify(proposal).replace('"action":"propose"','"action":"propose","action":"accept"'))).status,400);
    assert.equal((await post(path(order),owner.token,{...proposal,actorId:other.id})).status,400);
    assert.equal((await post(path(order),driver.token,proposal)).status,404);
    assert.equal((await post(path(order),owner.token,{...proposal,orderId:foreign})).status,404);
    const ack=ok(await post(path(order),owner.token,proposal));
    assert.deepEqual(ack,{assignmentId:proposal.assignmentId,requestId:proposal.requestId,recordedAction:'propose',recordedRevision:1});
    assert.deepEqual(ok(await post(path(order),owner.token,proposal)),ack,'exact retry returns same historical receipt');
    const list=ok(await get(inbox,driver.token));
    assert.equal(list.items.length,1);assert.equal(list.items[0].view.orderId,order);
    assert.match(list.items[0].orderNumber,/^[1-9][0-9]*$/);
    assert.equal(list.items[0].view.canAccept,true);
    assert.deepEqual(Object.keys(list.items[0]).sort(),['orderNumber','view']);
    assert.equal((await get('/api/orders/'+order,driver.token)).status,403);
    for(const route of ['/payments','/messages','/photos']){
      assert.equal((await get('/api/orders/'+order+route,driver.token)).status,403);
    }
    assert.equal((await get(path(order),replacement.token)).status,404);
    const {expiresAt:_,...common}=proposal;
    const accept={...common,action:'accept',expectedRevision:1,requestId:randomUUID()};
    assert.equal((await post(path(order),owner.token,accept)).status,404);
    assert.equal(ok(await post(path(order),driver.token,accept)).recordedRevision,2);
    assert.equal(ok(await get(path(order),owner.token)).state,'accepted');
    assert.equal(ok(await get(inbox,driver.token)).items[0].view.state,'accepted');
    const revoke={...common,action:'revoke',expectedRevision:2,requestId:randomUUID()};
    const revoked=ok(await post(path(order),driver.token,revoke));
    assert.equal(revoked.recordedRevision,3);
    assert.deepEqual(ok(await post(path(order),driver.token,revoke)),revoked);
    assert.deepEqual(ok(await get(inbox,driver.token)),{items:[]});
    assert.equal(ok(await get(path(order),owner.token)).state,'empty');
    assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from order_contact_events where order_id=$1',[order]))?.n,3);

    // Reassignment away and back changes irreversible scope; old receipt
    // and old consent cannot become current again. Existing app paths do this.
    const next={...proposal,assignmentId:randomUUID(),requestId:randomUUID(),expiresAt:Date.now()+3600000};
    ok(await post(path(order),owner.token,next));
    ok(await t.api('POST','/api/vehicles/'+car.id+'/driver',{phone:phone(4)},owner.token));
    const changed=ok(await get(path(order),owner.token));
    assert.notEqual(changed.scopeEpoch,empty.scopeEpoch);assert.equal(changed.contactId,replacement.id);
    assert.equal((await get(path(order),driver.token)).status,404);
    ok(await t.api('POST','/api/vehicles/'+car.id+'/driver',{phone:phone(3)},owner.token));
    const returned=ok(await get(path(order),owner.token));
    assert.notEqual(returned.scopeEpoch,empty.scopeEpoch);assert.equal(returned.state,'empty');
    assert.deepEqual(ok(await get(inbox,driver.token)),{items:[]});
    assert.notEqual((await post(path(order),owner.token,next)).status,200);

    // Parallel commands for a fresh scope cannot occupy the same role slot twice.
    const raceBase={...proposal,scopeEpoch:returned.scopeEpoch,expiresAt:Date.now()+3600000};
    const left={...raceBase,assignmentId:randomUUID(),requestId:randomUUID()};
    const right={...raceBase,assignmentId:randomUUID(),requestId:randomUUID()};
    const race=await Promise.all([post(path(order),owner.token,left),post(path(order),owner.token,right)]);
    assert.deepEqual(race.map(r=>r.status).sort((a,b)=>a-b),[200,409]);
    const winner=race[0].status===200?left:right;
    const active=ok(await get(path(order),owner.token));
    assert.equal(active.assignmentId,winner.assignmentId);
    assert.equal(active.state,'pending');
    const before=await t.db.one<{n:number}>('select count(*)::int as n from order_contact_events where order_id=$1',[order]);
    const repeat=await Promise.all([post(path(order),owner.token,winner),post(path(order),owner.token,winner)]);
    assert.deepEqual(repeat.map(ok),[race.find(r=>r.status===200)!.body,race.find(r=>r.status===200)!.body]);
    assert.deepEqual(await t.db.one('select count(*)::int as n from order_contact_events where order_id=$1',[order]),before);

    // Independent withdrawal capacity: a fresh order allows just one atomic
    // actor/order reservation under two concurrent requests. Read/change counters
    // remain untouched. This uses the same durable table and deployed key.
    const budgetOrder=await createOrder(car.id,owner.token);
    const limited={...max,actor_order:1};
    const budget=createOrderContactDriverBudget(t.db,{caps:{read:max,change:max,withdraw:limited},
      identityKey,verifiedDeployment:gate});
    const ownerActor={userId:owner.id,sessionHash:sha256(owner.token)};
    const permits=await Promise.all([budget.reserve(ownerActor,budgetOrder,'withdraw'),budget.reserve(ownerActor,budgetOrder,'withdraw')]);
    assert.deepEqual(permits.sort(),[false,true]);
    assert.equal(await budget.reserve(ownerActor,budgetOrder,'read'),true);

    // Revoke the session at the real canonical source; old bearer cannot see
    // invitations or accept a previously loaded command.
    await t.db.query('delete from sessions where token_hash=$1',[sha256(driver.token)]);
    assert.equal((await get(inbox,driver.token)).status,401);
    const {expiresAt:unused,...raceCommon}=winner;
    assert.equal((await post(path(order),driver.token,{...raceCommon,action:'accept',expectedRevision:1,requestId:randomUUID()})).status,401);
    assert.equal(ok(await get(path(order),owner.token)).state,'pending');

    // Deployment marker mismatch and disabled generation trigger fail closed.
    await t.db.query("update order_contact_pilot_marker set run_id=$1",[randomBytes(32).toString('hex')]);
    assert.equal(await t.db.tx(gate),false);
    assert.equal((await get(path(order),owner.token)).status,404);
    await t.db.query('update order_contact_pilot_marker set run_id=$1',[runId]);
    await t.db.exec('alter table public.vehicles disable trigger z_order_contact_generation');
    assert.equal(await t.db.tx(gate),false);
    assert.equal((await get(path(order),owner.token)).status,404);
    await t.db.exec('alter table public.vehicles enable trigger z_order_contact_generation');
    // No hidden production grant: ordinary order detail unchanged throughout.
    assert.equal((await get('/api/orders/'+order,driver.token)).status,401);
  }finally{
    if(server)await new Promise<void>(resolve=>{server!.close(()=>resolve());server!.closeAllConnections();});
    await t.close();
  }
});
