import type {Db,Queryable} from '../db/index.ts';
import {forbidden,type AuthUser} from '../http/router.ts';
import {config,isProd} from '../config.ts';
import {assertSyntheticDatabase,type SyntheticFleet,type SyntheticVehicle} from './seedSyntheticTechnicalFleet.ts';
import {FleetTechnicalOrganizationAccess,type TechnicalVehicleGrant} from './fleetTechnicalOrganizationAccess.ts';
import {OrganizationComponentRegistryAuthority,OrganizationComponentCalendarAuthority} from './organizationComponentRegistryAuthority.ts';
import {ComponentServiceRegistry,readServiceRegistryRows} from './componentServiceRegistry.ts';
import {CanonicalComponentCalendarSource} from './canonicalComponentCalendarSource.ts';
import {OrganizationComponentTaskAuthority} from './organizationComponentTaskAuthority.ts';
import {ComponentServiceTaskStore} from './componentServiceTaskStore.ts';
import {OrganizationPlanningGrants} from './organizationPlanningGrants.ts';
import {ComponentPlanningQueueSource} from './componentPlanningQueueSource.ts';
import {FleetTechnicalWorkspaceSqlSource,readFleetTechnicalVehicleCohort} from './fleetTechnicalWorkspaceSqlSource.ts';
import {FleetTechnicalWorkspaceReport} from './fleetTechnicalWorkspaceReport.ts';
import {FleetOwnerOverviewSource} from './fleetOwnerOverviewSource.ts';
import {ComponentReminderPreferenceStore} from './componentReminderPreferenceStore.ts';
import {VehicleTechnicalHistoryReport,type VehicleTechnicalHistorySource} from './vehicleTechnicalHistoryReport.ts';
import {decodeFleetComponentEvents} from './fleetComponentStore.ts';
import {decodeFleetInternalRepairEvents} from './fleetInternalRepairStore.ts';
import type {FleetTechnicalFixture,FixtureFeature} from './fleetTechnicalFixtureCapability.ts';
import type {ComponentEvent,ComponentScope} from '../domain/fleetComponentLifecycle.ts';
import type {ComponentTaskScope} from '../domain/componentServiceTask.ts';
const day=86400000;
const normalized=(v:unknown):unknown=>Array.isArray(v)?v.map(normalized):v&&typeof v==='object'?
  Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,normalized(x)])):v;
const same=(a:unknown,b:unknown)=>JSON.stringify(normalized(a))===JSON.stringify(normalized(b));
export function syntheticTaskScopeAllowed(f:SyntheticFleet,s:ComponentTaskScope){
  return f.vehicles.some(v=>same(v.scope,{organizationId:s.organizationId,vehicleId:s.vehicleId,
    componentId:s.componentId,installationEventId:s.installationEventId,policyRevisionId:s.policyRevisionId}));
}
/** Dedicated fixture composition, not a production epoch/repair verifier.
 * Only seeded exact identities, sessions and frozen source records qualify.
 * All displayed history is read from the canonical SQL streams. */
export async function createSyntheticTechnicalFixture(db:Db,f:SyntheticFleet):Promise<FleetTechnicalFixture>{
  if(isProd||!config.sandboxInstance||db.driver!=='pg')throw Error('fleet_fixture_only');
  await assertSyntheticDatabase(db,f.identity);
  const account=(actor:AuthUser)=>actor.id===f.owner.id?f.owner:actor.id===f.mechanic.id?f.mechanic:null;
  const vehicle=(s:ComponentScope)=>s.organizationId===f.organizationId?f.vehicles.find(v=>v.scope.vehicleId===s.vehicleId):undefined;
  const live=async(q:Queryable,actor:AuthUser,lock=false)=>{
    await assertSyntheticDatabase(q,f.identity);
    const a=account(actor);
    if(!a||actor.status!=='active'||actor.owner_id!==null||actor.roles.length!==1||actor.roles[0]!== (a.role==='owner'?'client':'driver'))return null;
    const r=await q.one<{id:string}>(`select m.id from fleet_organization_memberships m
      join sessions s on s.user_id=m.user_id and s.token_hash=$4 and s.expires_at>clock_timestamp()
      join users u on u.id=m.user_id join fleet_organizations o on o.id=m.organization_id
      where m.id=$1 and m.user_id=$2 and m.organization_id=$3 and m.ended_at is null and m.member_role=$5
      and o.created_by=$6 and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
      and u.admin_preview_until is null and u.owner_id is null and u.roles=array[$7]::text[]${lock?' for share of s':''}`,
      [a.membershipId,a.id,f.organizationId,a.sessionHash,a.role,f.owner.id,a.role==='owner'?'client':'driver']);
    return r?.id===a.membershipId?a:null;
  };
  const epoch=async(q:Queryable,v:SyntheticVehicle)=>{
    // Fixture-only freeze: even unrelated vehicle edits invalidate the
    // grant. A transfer away/back cannot reauthorize old fixture history.
    const r=await q.one<{ok:boolean}>('select true as ok from vehicles where id=$1 and owner_id=$2 and xmin::text=$3',
      [v.scope.vehicleId,f.owner.id,v.tupleVersion]);
    return r?.ok===true;
  };
  const access=new FleetTechnicalOrganizationAccess({
    organization:async(q,a,o)=>o===f.organizationId&&!!await live(q,a),
    selectedOrganization:async(q,a)=>await live(q,a)?f.organizationId:null,
    vehicle:async(q,a,g)=>{
      const x=await live(q,a),v=vehicle(g);
      return !!x&&!!v&&g.membershipId===x.membershipId&&g.audience===x.role&&g.legacyOwnerId===f.owner.id&&
        (x.role==='owner'?g.vehicleScopeId===null:g.vehicleScopeId===f.grantId&&v===f.vehicles[0])&&await epoch(q,v);
    }
  });
  const physical=async(q:Queryable,v:SyntheticVehicle)=>{
    const rows=await q.query<Parameters<typeof decodeFleetComponentEvents>[0][number]>(
      'select sequence,event_id,actor_id,recorded_at_ms,payload from fleet_component_events where organization_id=$1 and vehicle_id=$2 order by sequence limit 10001',
      [f.organizationId,v.scope.vehicleId]);
    return decodeFleetComponentEvents(rows);
  };
  const evidence=async(q:Queryable,g:TechnicalVehicleGrant,events?:readonly ComponentEvent[])=>{
    const v=vehicle(g);if(!v||!await epoch(q,v))return false;
    const e=events??await physical(q,v),r=await readServiceRegistryRows(q,{organizationId:f.organizationId,vehicleId:v.scope.vehicleId});
    return same(e,v.events)&&r.length===1&&same({...r[0],recorded_at_ms:Number(r[0].recorded_at_ms)},v.revision);
  };
  const repairHistory=async(q:Queryable,v:SyntheticVehicle)=>{
    const keys=await q.query<{repair_id:string}>('select repair_id from fleet_internal_repairs where organization_id=$1 and vehicle_id=$2 limit 2',[f.organizationId,v.scope.vehicleId]);
    if(keys.length!==1||keys[0].repair_id!==v.repairId)return null;
    const rows=await q.query<Parameters<typeof decodeFleetInternalRepairEvents>[0][number]>(
      'select sequence,event_id,actor_id,at_ms,payload from fleet_internal_repair_events where organization_id=$1 and vehicle_id=$2 and repair_id=$3 order by sequence limit 1001',
      [f.organizationId,v.scope.vehicleId,v.repairId]);
    const events=decodeFleetInternalRepairEvents(rows);
    return same(events,v.repairEvents)?[{repairId:v.repairId,events}]:null;
  };
  const registry=new ComponentServiceRegistry(db,new OrganizationComponentRegistryAuthority(access,{
    inventory:async(q,_a,g,e)=>evidence(q,g,e),
    policy:async()=>false,confirm:async()=>null,odometer:async()=>null
  }));
  const taskProof=new OrganizationComponentTaskAuthority(access,{
    read:async(q,_a,g,s)=>syntheticTaskScopeAllowed(f,s)&&await evidence(q,g),
    write:async(q,a,g,s,_t,action)=>action.kind!=='completed'&&syntheticTaskScopeAllowed(f,s)&&!!await live(q,a,true)&&await evidence(q,g),
    assignee:async(q,_a,g,s,a)=>g.audience==='owner'&&s.vehicleId===f.vehicles[0].scope.vehicleId&&
      a.userId===f.mechanic.id&&a.membershipId===f.mechanic.membershipId&&await evidence(q,g),
    repairIds:async()=>[],repair:async()=>false
  });
  const tasks=new ComponentServiceTaskStore(db,taskProof);
  const planning=new ComponentPlanningQueueSource(new OrganizationPlanningGrants(access,{
    inventory:async(q,a,req,grants)=>{
      const x=await live(q,a);if(!x||req.organizationId!==f.organizationId||x.role!==req.audience)return false;
      for(const g of grants)if(!await evidence(q,g))return false;return true;
    },
    task:async(q,_a,g,t,e)=>syntheticTaskScopeAllowed(f,t)&&await evidence(q,g,e)
  }));
  const allVehicles=async(q:Queryable,a:AuthUser,req:{organizationId:string;audience:'owner'|'mechanic'},ids:readonly string[])=>{
    const x=await live(q,a);
    if(!x||req.organizationId!==f.organizationId||x.role!==req.audience)return false;
    const expected=x.role==='owner'?f.vehicles:f.vehicles.slice(0,1);
    if(!same([...ids].sort(),expected.map(v=>v.scope.vehicleId).sort()))return false;
    for(const v of expected)await access.require(q,a,{organizationId:f.organizationId,vehicleId:v.scope.vehicleId},req.audience);
    return true;
  };
  const overview=new FleetOwnerOverviewSource({repairRegistry:async(q,a,req,ids)=>{
    if(!await allVehicles(q,a,req,ids))return false;
    for(const v of f.vehicles)if(!await repairHistory(q,v))return false;
    return true;
  }});
  const sql=new FleetTechnicalWorkspaceSqlSource({defectRegistry:async()=>false,procurementAggregate:async()=>false},undefined,planning,overview);
  const workspace=new FleetTechnicalWorkspaceReport(db,{read:async(q,a,req,now)=>{
    const cohort=await readFleetTechnicalVehicleCohort(q,a,req);
    if(!cohort.complete||!await allVehicles(q,a,req,cohort.items.map(v=>v.vehicleId)))throw forbidden();
    return sql.read(q,a,req,now);
  }});
  const source:VehicleTechnicalHistorySource={
    readAuthorized:async(q,a,req,now)=>{
      const s={organizationId:req.organizationId,vehicleId:req.vehicleId},g=await access.require(q,a,s,'owner'),v=vehicle(s);
      if(!v)return null;
      const events=await physical(q,v),internal=await repairHistory(q,v);
      if(!internal||!await evidence(q,g,events))return null;
      return {scope:s,payerId:a.id,asOfMs:now,fromMs:req.fromMs,toMs:req.toMs,internal:{coverage:'complete',items:internal},
        external:{coverage:'unavailable',items:[]},components:{coverage:'complete',events},cycles:{coverage:'complete',items:[]},
        aliases:[],postings:{coverage:'unavailable',items:[]}};
    },
    verifyCurrent:async(q,a,r,input)=>{
      const g=await access.require(q,a,{organizationId:r.organizationId,vehicleId:r.vehicleId},'owner');
      return await evidence(q,g,input.components.events);
    }
  };
  const preferences=new ComponentReminderPreferenceStore(db,{authorize:async(q,a,o,m,role)=>{
    const x=await live(q,a);return !!x&&o===f.organizationId&&m===x.membershipId&&role===x.role;
  }});
  const calendar=new CanonicalComponentCalendarSource(registry,new OrganizationComponentCalendarAuthority(access),day);
  return {routes:{enabled:true,schemaVerified:true,registry,maxReadingAgeMs:day,taskStore:tasks,workspace,
    history:new VehicleTechnicalHistoryReport(db,source),reminderPreferences:preferences},calendar,
    select:async(q,a,h)=>{
      const x=await live(q,a);if(!x||h!==x.sessionHash)return null;
      const features:FixtureFeature[]=x.role==='owner'?['workspace','tasks','history','plan','reminders','calendar']:['workspace','tasks','reminders'];
      return {organizationId:f.organizationId,membershipId:x.membershipId,audience:x.role,features};
    }};
}
