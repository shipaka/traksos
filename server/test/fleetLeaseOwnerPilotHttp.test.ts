import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type {AddressInfo} from 'node:net';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {setup,ok,TEST_DB} from './helpers.ts';
import {leaseContractManifestDigest,leaseContractRevisionDigest} from '../src/services/fleetLeaseContractSnapshot.ts';
import type {LeaseContractEvidence} from '../src/domain/fleetLeaseContractEvidence.ts';
import type {Deps} from '../src/app.ts';

const enabled=process.env.TRAKSOS_LEASE_OWNER_HTTP_TEST==='1';
function requireDisposable(){
  if(!enabled)throw Error('owner pilot HTTP opt-in required');
  const u=new URL(TEST_DB);
  if(!['postgres:','postgresql:'].includes(u.protocol)||!['127.0.0.1','localhost','[::1]'].includes(u.hostname)||
    u.pathname!=='/traksos_lease_owner_http_test'||!u.username||!u.port||u.search||u.hash)
    throw Error('explicit local disposable owner HTTP test DB required');
}
test('owner pilot real HTTP: default off, canonical owner, independent calendar/preferences, revocation and no new roles',
  {skip:!enabled,timeout:90000},async()=>{
  // Existing setup resets public. Never allow this opt-in on the normal or production DB.
  requireDisposable();
  const t=await setup();
  let server:http.Server|undefined,shutdown:(()=>Promise<void>|undefined)|undefined;
  try{
    assert.equal(t.db.driver,'pg');t.clock.set(new Date().toISOString());
    for(const name of ['fleet_lease_contract_revisions_candidate.sql','fleet_lease_contract_publications_candidate.sql',
      'fleet_lease_calendar_budget_candidate.sql','fleet_lease_preference_grants_candidate.sql',
      'fleet_lease_reminder_preferences_candidate.sql'])
      await t.db.exec(readFileSync(new URL('../../docs/sql/'+name,import.meta.url),'utf8'));
    const a=await t.login('+79996664701'),b=await t.login('+79996664702'),driver=await t.login('+79996664703','driver');
    const capPath='/api/fleet/lease-calendar-capability',calendar='/api/fleet/lease-calendar',
      prefCap='/api/fleet/lease-reminder-capability',prefs='/api/fleet/lease-reminder-preferences';
    assert.equal((await t.api('GET',capPath,undefined,a.token)).status,404);
    assert.equal(ok(await t.api('GET','/api/me',undefined,a.token)).fleetLeaseOwnerPilotEnabled,undefined);
    const vehicle=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token)).id as string;
    const org=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values($1) returning id',[a.id]))!.id;
    const member=(await t.db.one<{id:string}>(`insert into fleet_organization_memberships
      (organization_id,user_id,member_role,granted_by) values($1,$2,'owner',$2) returning id`,[org,a.id]))!.id;
    const dates=(await t.db.one<{today:string;due:string;until:string}>(
      "select to_char((clock_timestamp() at time zone 'Europe/Moscow')::date,'YYYY-MM-DD') as today,"+
      "to_char((clock_timestamp() at time zone 'Europe/Moscow')::date+7,'YYYY-MM-DD') as due,"+
      "to_char((clock_timestamp() at time zone 'Europe/Moscow')::date+14,'YYYY-MM-DD') as until"))!;
    const epoch=randomUUID(),grantRevision=randomUUID(),vehicleEpoch=randomUUID(),snapshotRevision=randomUUID();
    const scope={organizationId:org,authorityEpoch:epoch,snapshotRevision},vehicles=[{vehicleId:vehicle,vehicleEpoch}];
    const row:LeaseContractEvidence={organizationId:org,authorityEpoch:epoch,contractId:'synthetic-contract',
      vehicleId:vehicle,vehicleEpoch,kind:'leasing',revision:1,state:'confirmed',startOn:dates.today,endOn:dates.due,
      assetOwnerPartyId:'synthetic-lessor',fleetPartyId:'synthetic-fleet',documentRevisionId:'synthetic-doc',
      maintenance:'fleet',repair:'shared'};
    await t.db.query(`insert into fleet_lease_contract_revisions
      (organization_id,authority_epoch,contract_id,revision,vehicle_id,vehicle_epoch,kind,state,start_on,end_on,
       asset_owner_party_id,fleet_party_id,document_revision_id,maintenance,repair,request_id,actor_id)
      values($1,$2,$3,1,$4,$5,'leasing','confirmed',$6,$7,$8,$9,$10,'fleet','shared',$11,$12)`,
      [org,epoch,row.contractId,vehicle,vehicleEpoch,dates.today,dates.due,row.assetOwnerPartyId,row.fleetPartyId,row.documentRevisionId,randomUUID(),a.id]);
    const digest=leaseContractManifestDigest(scope,vehicles,[row]),documentDigest=leaseContractRevisionDigest(row);
    await t.db.query(`insert into fleet_lease_contract_publications
      (organization_id,authority_epoch,snapshot_revision,generation,manifest_digest,approval_id,actor_id)
      values($1,$2,$3,1,$4,'synthetic-publication',$5)`,[org,epoch,snapshotRevision,digest,a.id]);
    await t.db.query(`insert into fleet_lease_preference_grants
      (grant_revision,authority_epoch,organization_id,recipient_id,membership_id,approval_evidence_id,vehicle_manifest)
      values($1,$2,$3,$4,$5,'synthetic-pref-approval',$6::jsonb)`,[grantRevision,epoch,org,a.id,member,JSON.stringify(vehicles)]);
    let production=true,preference=true;
    // Independent synthetic approved evidence for this exact fixture only.
    // These callbacks are never provided by the production root.
    const options:NonNullable<Deps['fleetLeaseOwnerPilot']>={
      enabled:true,allowProduction:()=>production,allowCalendar:()=>true,allowPreferences:()=>preference,
      calendarPolicy:{
        selectOwner:async(_q,c)=>c.actorId===a.id?{ownerId:a.id,coverage:'complete',scope,vehicles}:null,
        allowPublication:async(_q,c,_g,p)=>c.actorId===a.id&&p.manifestDigest===digest&&p.approvalId==='synthetic-publication',
        verifiedDocuments:async(_q,c,_s,rows)=>c.actorId===a.id&&rows.length===1&&leaseContractRevisionDigest(rows[0])===documentDigest?[documentDigest]:[]
      },
      preferenceVerifier:{current:async(_q,c,g)=>c.actorId===a.id&&g.organizationId===org&&g.authorityEpoch===epoch&&
        g.grantRevision===grantRevision&&g.membershipId===member&&g.approvalEvidenceId==='synthetic-pref-approval'&&
        JSON.stringify(g.vehicles)===JSON.stringify(vehicles)},
      budget:{key:Buffer.alloc(32,1),perActorPerMinute:60,globalPerMinute:120,preferenceReadPerActorPerMinute:20,preferenceWritePerActorPerMinute:10},
      intent:{key:Buffer.alloc(32,2),deploymentId:'isolated-test',ttlMs:30000,now:Date.now},
      capability:{key:Buffer.alloc(32,3),deploymentId:'isolated-test',ttlMs:30000,now:()=>Math.floor(performance.now())},
      calendarCapability:{key:Buffer.alloc(32,4),deploymentId:'isolated-test',ttlMs:30000,now:()=>Math.floor(performance.now())}
    };
    const {createApp}=await import('../src/app.ts');
    const app=createApp({db:t.db,sms:t.sms,push:t.push,payments:t.payments,now:t.clock.now,fleetLeaseOwnerPilot:options});
    shutdown=app.shutdownFleetLeaseOwnerPilot;
    server=http.createServer((req,res)=>void app.handle(req,res));
    const s=server;await new Promise<void>(r=>s.listen(0,'127.0.0.1',r));
    const base='http://127.0.0.1:'+(s.address() as AddressInfo).port;
    async function call(path:string,token?:string,binding?:string,body?:unknown){
      const response=await fetch(base+path,{method:body===undefined?'GET':'POST',
        headers:{...(token?{authorization:'Bearer '+token}:{}),...(binding?{'x-traksos-lease-binding':binding}:{}),
          ...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
      return {status:response.status,body:await response.json(),cache:response.headers.get('cache-control')};
    }
    const bind=(v:{sessionEpoch:string;scopeEpoch:string})=>v.sessionEpoch+'.'+v.scopeEpoch;
    assert.equal((await call(capPath)).status,401);
    assert.equal((await call(capPath,b.token)).status,403);
    assert.equal((await call(capPath,driver.token)).status,403);
    assert.equal(ok(await call('/api/me',a.token)).fleetLeaseOwnerPilotEnabled,true);
    assert.equal(ok(await call('/api/me',driver.token)).fleetLeaseOwnerPilotEnabled,undefined);
    const c=await call(capPath,a.token);assert.equal(c.cache,'no-store');const proof=ok(c);
    const query=calendar+'?from='+dates.today+'&to='+dates.until;
    assert.equal((await call(query,a.token)).status,403);
    assert.equal((await call(query,b.token,bind(proof))).status,403);
    const list=ok(await call(query,a.token,bind(proof)));
    assert.equal(list.status,'complete');assert.equal(list.items.length,1);assert.equal(list.items[0].vehicle_id,vehicle);
    assert.equal(list.items[0].vehicle_label,'DAF XF');
    assert.doesNotMatch(JSON.stringify(list),/synthetic-contract|synthetic-doc|synthetic-lessor/);
    preference=false;assert.equal((await call(prefCap,a.token)).status,403);
    assert.equal(ok(await call(query,a.token,bind(proof))).status,'complete');preference=true;
    const pc=ok(await call(prefCap,a.token));assert.notEqual(bind(pc),bind(proof));
    assert.equal((await call(prefs,a.token,bind(proof))).status,403);
    const initial=ok(await call(prefs,a.token,bind(pc)));
    assert.equal(initial.value.enabled,false);
    const repeated=await fetch(base+prefs,{method:'POST',headers:{authorization:'Bearer '+a.token,'x-traksos-lease-binding':bind(pc),'content-type':'application/json'},
      body:JSON.stringify({intent:initial.intent,expectedRevision:null,enabled:true,leadDays:[7,30]}).replace('"enabled":true','"enabled":false,"enabled":true')});
    assert.equal(repeated.status,400);await repeated.text();
    assert.equal(await t.db.one('select revision from fleet_lease_reminder_preferences where recipient_id=$1',[a.id]),null);
    const saved=ok(await call(prefs,a.token,bind(pc),{intent:initial.intent,expectedRevision:null,enabled:true,leadDays:[7,30]}));
    assert.equal(saved.status,'saved');assert.deepEqual(saved.value.leadDays,[7,30]);
    assert.deepEqual(await t.db.one('select enabled,lead_days from fleet_lease_reminder_preferences where recipient_id=$1',[a.id]),{enabled:true,lead_days:[7,30]});
    await t.db.query("update fleet_organization_memberships set ended_at=clock_timestamp(),ended_by=$1,end_reason='synthetic-revoke' where id=$2",[a.id,member]);
    assert.equal((await call(capPath,a.token)).status,403);
    assert.equal(ok(await call(query,a.token,bind(proof))).status,'unavailable');
    assert.equal((await call(prefCap,a.token)).status,403);
    assert.equal((await call(prefs,a.token,bind(pc))).status,403);
    production=false;assert.equal((await call(capPath,a.token)).status,403);
    assert.deepEqual(await t.db.one('select roles,owner_id from users where id=$1',[a.id]),{roles:['client'],owner_id:null});
  }finally{
    try{await shutdown?.();if(server){server.closeAllConnections();await new Promise<void>(r=>server!.close(()=>r()));}}
    finally{await t.close();}
  }
});
