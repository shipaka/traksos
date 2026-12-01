import {randomUUID,randomBytes,createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {installFleetTechnicalFixtureSchema,fixtureIdentityAllowed} from '../db/fleetTechnicalFixtureSchema.ts';
import {config,isProd} from '../config.ts';
import type {ComponentEvent,ComponentScope} from '../domain/fleetComponentLifecycle.ts';
import {projectFleetComponents} from '../domain/fleetComponentLifecycle.ts';
import type {ComponentTaskScope,ComponentTaskEvent} from '../domain/componentServiceTask.ts';
import {projectComponentServiceTask} from '../domain/componentServiceTask.ts';
import {decodeServiceRegistry} from './componentServiceRegistry.ts';
import type {InternalRepairEvent} from '../domain/fleetInternalRepair.ts';
import {projectFleetInternalRepair} from '../domain/fleetInternalRepair.ts';
const day=86400000;
export type FixtureIdentity={expectedDatabase:string;nonce:string;digest:string};
type Account={id:string;membershipId:string;sessionHash:string;role:'owner'|'mechanic'};
export type SyntheticVehicle={scope:ComponentTaskScope;tupleVersion:string;events:ComponentEvent[];
  revision:Parameters<typeof decodeServiceRegistry>[2][number];repairId:string;repairEvents:InternalRepairEvent[]};
export type SyntheticFleet={identity:FixtureIdentity;organizationId:string;owner:Account;mechanic:Account;grantId:string;vehicles:SyntheticVehicle[]};
const hash=(token:string)=>createHash('sha256').update(token).digest('hex');
export async function assertSyntheticDatabase(q:Queryable,i:FixtureIdentity){
  if(isProd||!config.sandboxInstance)throw Error('fleet_fixture_only');
  const db=await q.one<{name:string}>('select current_database() as name');
  if(!db||db.name!==i.expectedDatabase)throw Error('fixture_database_mismatch');
  const rows=await q.query<{nonce:string}>('select nonce from public.fleet_fixture_guard limit 2');
  if(rows.length!==1||!fixtureIdentityAllowed(db.name,i.expectedDatabase,rows[0].nonce,i.nonce))throw Error('fixture_guard_mismatch');
  const applied=await q.query<{digest:string}>('select digest from public.fleet_technical_fixture_installation limit 2');
  if(applied.length!==1||applied[0].digest!==i.digest)throw Error('fixture_schema_digest_mismatch');
}
export function buildSyntheticVehicle(organizationId:string,ownerId:string,mechanicId:string,index:number,now:number):Omit<SyntheticVehicle,'tupleVersion'>{
  if(!Number.isSafeInteger(now)||now<60*day||![0,1].includes(index))throw Error('invalid_fixture_time');
  const vehicleId=randomUUID(),componentId=randomUUID(),installationEventId=randomUUID(),policyRevisionId=randomUUID();
  const scope={organizationId,vehicleId,componentId,installationEventId,policyRevisionId};
  const installed=now-(index===0?32:12)*day,repairId=randomUUID(),inspection=randomUUID();
  const event=(id:string,atMs:number)=>({id,actorId:ownerId,atMs,recordedAtMs:atMs,odometerKm:null,
    evidence:{sourceType:'inspection' as const,sourceRef:inspection},reason:'Синтетический тестовый осмотр'});
  const events:ComponentEvent[]=[{...event(randomUUID(),installed-1000),kind:'registered',
    component:{componentId,kind:index===0?'aggregate':'battery',label:index===0?'Компрессор (тест)':'АКБ (тест)',manufacturer:null,article:null,serial:null}},
    {...event(installationEventId,installed),kind:'installed',componentId,position:index===0?'ENGINE/A':'BATTERY/A'}];
  const revision={component_id:componentId,installation_event_id:installationEventId,revision_id:policyRevisionId,
    previous_revision_id:null,sequence:1,actor_id:ownerId,recorded_at_ms:installed,command:{kind:'policy',revisionId:policyRevisionId,
      expectedRevisionId:null,sourceRef:'fixture-policy-'+index,settings:{source:'owner_confirmed',intervalDays:30,
        intervalKm:null,leadDays:7,leadKm:0}},proof:null};
  const started=now-5*day,finished=started+3600000;
  const repairEvents:InternalRepairEvent[]=index===0?[
    {id:randomUUID(),actorId:ownerId,atMs:started-1000,kind:'opened',description:'Тестовый осмотр компрессора',defectIds:[],plannedEndMs:finished},
    {id:randomUUID(),actorId:mechanicId,atMs:started,kind:'started'},
    {id:randomUUID(),actorId:mechanicId,atMs:finished,kind:'reported',report:{finishedAtMs:finished,
      workSummary:'Тестовая проверка крепления компрессора',labor:[{lineId:randomUUID(),workerId:mechanicId,
        fromMs:started,toMs:finished,description:'Синтетический осмотр'}],materials:[],evidenceRef:randomUUID()}},
    {id:randomUUID(),actorId:ownerId,atMs:finished+1000,kind:'confirmed',basis:'Независимое подтверждение тестового сценария',evidenceRef:randomUUID()}
  ]:[{id:randomUUID(),actorId:ownerId,atMs:now-2*day,kind:'opened',description:'Тестовая проверка АКБ',defectIds:[],plannedEndMs:now+day}];
  const vehicleScope:ComponentScope={organizationId,vehicleId};
  projectFleetComponents(vehicleScope,events,now);
  decodeServiceRegistry(vehicleScope,events,[revision],now);
  projectFleetInternalRepair({...vehicleScope,repairId},repairEvents,now);
  return {scope,events,revision,repairId,repairEvents};
}
/** Explicit, disposable empty sandbox only. Tokens are random and returned
 * only to the caller in memory. Never print or save them in the repository. */
export async function seedSyntheticTechnicalFleet(db:Db,options:{expectedDatabase:string;nonce:string}){
  const installed=await installFleetTechnicalFixtureSchema(db,options);
  const identity={...options,digest:installed.digest},organizationId=randomUUID(),grantId=randomUUID();
  const ownerToken=randomBytes(32).toString('hex'),mechanicToken=randomBytes(32).toString('hex');
  const owner:Account={id:randomUUID(),membershipId:randomUUID(),sessionHash:hash(ownerToken),role:'owner'};
  const mechanic:Account={id:randomUUID(),membershipId:randomUUID(),sessionHash:hash(mechanicToken),role:'mechanic'};
  const now=Date.now();
  const fleet=await db.tx(async q=>{
    await assertSyntheticDatabase(q,identity);
    await q.query("select pg_advisory_xact_lock(hashtext('traksos-fleet-fixture-seed'))");
    // No seeding beside existing accounts or vehicles, not even demo ones.
    if(await q.one('select id from users limit 1')||await q.one('select id from vehicles limit 1')||
      await q.one('select id from fleet_organizations limit 1'))throw Error('fixture_seed_requires_empty_database');
    for(const [a,phone,name,role] of [[owner,'+70000000001','Владелец (тест)','client'],[mechanic,'+70000000002','Механик (тест)','driver']] as const){
      await q.query('insert into users(id,phone,name,roles,status,created_at) values($1,$2,$3,array[$4]::text[],\'active\',to_timestamp($5))',
        [a.id,phone,name,role,(now-60*day)/1000]);
      await q.query("insert into sessions(token_hash,user_id,expires_at,device) values($1,$2,clock_timestamp()+interval '2 hours','isolated-technical-fixture')",[a.sessionHash,a.id]);
    }
    await q.query('insert into fleet_organizations(id,created_by,created_at) values($1,$2,to_timestamp($3))',[organizationId,owner.id,(now-60*day)/1000]);
    for(const a of [owner,mechanic])await q.query('insert into fleet_organization_memberships(id,organization_id,user_id,member_role,started_at,granted_by) values($1,$2,$3,$4,to_timestamp($5),$6)',
      [a.membershipId,organizationId,a.id,a.role,(now-60*day)/1000,owner.id]);
    const vehicles:SyntheticVehicle[]=[];
    for(const index of [0,1]){
      const v=buildSyntheticVehicle(organizationId,owner.id,mechanic.id,index,now),s=v.scope;
      const inserted=await q.one<{tupleVersion:string}>('insert into vehicles(id,owner_id,brand,model,year,created_at) values($1,$2,$3,$4,2020,to_timestamp($5)) returning xmin::text as "tupleVersion"',
        [s.vehicleId,owner.id,index===0?'КамАЗ (тест)':'МАЗ (тест)',index===0?'Тягач':'Грузовик',(now-60*day)/1000]);
      if(!inserted)throw Error('fixture_vehicle_insert_failed');
      await q.query('insert into fleet_component_streams(organization_id,vehicle_id) values($1,$2)',[organizationId,s.vehicleId]);
      await q.query('insert into fleet_component_identities(organization_id,component_id,vehicle_id) values($1,$2,$3)',[organizationId,s.componentId,s.vehicleId]);
      for(const [n,e] of v.events.entries()){
        const {id,actorId,recordedAtMs,...payload}=e;
        await q.query('insert into fleet_component_events(organization_id,vehicle_id,sequence,event_id,actor_id,recorded_at_ms,payload) values($1,$2,$3,$4,$5,$6,$7::jsonb)',
          [organizationId,s.vehicleId,n+1,id,actorId,recordedAtMs,JSON.stringify(payload)]);
      }
      const r=v.revision;
      await q.query('insert into fleet_component_service_revisions(organization_id,vehicle_id,component_id,installation_event_id,revision_id,previous_revision_id,sequence,actor_id,recorded_at_ms,command,proof) values($1,$2,$3,$4,$5,null,1,$6,$7,$8::jsonb,null)',
        [organizationId,s.vehicleId,s.componentId,s.installationEventId,s.policyRevisionId,owner.id,r.recorded_at_ms,JSON.stringify(r.command)]);
      await q.query('insert into fleet_internal_repairs(organization_id,vehicle_id,repair_id) values($1,$2,$3)',[organizationId,s.vehicleId,v.repairId]);
      for(const [n,e] of v.repairEvents.entries()){
        const {id,actorId,atMs,...payload}=e;
        await q.query('insert into fleet_internal_repair_events(organization_id,vehicle_id,repair_id,sequence,event_id,actor_id,at_ms,payload) values($1,$2,$3,$4,$5,$6,$7,$8::jsonb)',
          [organizationId,s.vehicleId,v.repairId,n+1,id,actorId,atMs,JSON.stringify(payload)]);
        if(e.kind==='reported')for(const l of e.report.labor)await q.query('insert into fleet_internal_repair_labor_links(organization_id,vehicle_id,repair_id,line_id,worker_id,from_ms,to_ms) values($1,$2,$3,$4,$5,$6,$7)',
          [organizationId,s.vehicleId,v.repairId,l.lineId,l.workerId,l.fromMs,l.toMs]);
      }
      if(index===0){
        await q.query('insert into fleet_organization_vehicle_scopes(id,membership_id,vehicle_id,legacy_owner_id,granted_by) values($1,$2,$3,$4,$4)',
          [grantId,mechanic.membershipId,s.vehicleId,owner.id]);
        const task:ComponentTaskEvent[]=[{eventId:randomUUID(),actorId:owner.id,atMs:now-day,kind:'opened',plannedAtMs:now+day},
          {eventId:randomUUID(),actorId:owner.id,atMs:now-day+1000,kind:'assigned',assignee:{membershipId:mechanic.membershipId,userId:mechanic.id}}];
        projectComponentServiceTask(s,task,now);
        for(const [n,e] of task.entries()){
          const {eventId,actorId,atMs,...payload}=e;
          await q.query('insert into fleet_component_task_events(organization_id,vehicle_id,component_id,installation_event_id,policy_revision_id,sequence,event_id,actor_id,at_ms,payload) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)',
            [organizationId,s.vehicleId,s.componentId,s.installationEventId,s.policyRevisionId,n+1,eventId,actorId,atMs,JSON.stringify(payload)]);
        }
      }
      vehicles.push({...v,tupleVersion:inserted.tupleVersion});
    }
    return {identity,organizationId,owner,mechanic,grantId,vehicles} satisfies SyntheticFleet;
  });
  return {fleet,ownerToken,mechanicToken};
}
