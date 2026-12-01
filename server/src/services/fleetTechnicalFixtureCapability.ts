import type {Db,Queryable} from '../db/index.ts';
import {forbidden,type AuthUser} from '../http/router.ts';
import type {ComponentCalendarSource} from './componentMaintenanceCalendar.ts';
import type {registerFleetTechnicalModuleRoutes} from '../http/fleetTechnicalModuleRoutes.ts';
type Options=Parameters<typeof registerFleetTechnicalModuleRoutes>[2];
export type FixtureFeature='workspace'|'tasks'|'history'|'replacements'|'plan'|'reminders'|'calendar';
type Selection={organizationId:string;membershipId:string;audience:'owner'|'mechanic';features:readonly FixtureFeature[]};
export interface FleetTechnicalFixture {
  routes:Options;
  calendar?:ComponentCalendarSource;
  /** Must be verified server-side for this exact session, legal epoch and
   * membership. No arbitrary organization choice from HTTP or localStorage.
   * Each service STILL needs its own historical/data/action authority. */
  select(q:Queryable,actor:AuthUser,sessionHash:string):Promise<Selection|null>;
}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export const disabledTechnicalCapability={enabled:false as const};
export async function readTechnicalFixtureCapability(db:Db,f: FleetTechnicalFixture,actor:AuthUser,sessionHash:string){
  if(db.driver!=='pg'||actor.status!=='active'||!uuid(actor.id)||!/^[a-f0-9]{64}$/.test(sessionHash))return disabledTechnicalCapability;
  return db.tx(async q=>{
    await q.query('set transaction isolation level repeatable read read only');
    const s=await f.select(q,actor,sessionHash);
    if(!s||!uuid(s.organizationId)||!uuid(s.membershipId)||!['owner','mechanic'].includes(s.audience)||
      !Array.isArray(s.features)||new Set(s.features).size!==s.features.length||
      s.features.some(x=>!['workspace','tasks','history','replacements','plan','reminders','calendar'].includes(x)))return disabledTechnicalCapability;
    const live=await q.one<{id:string}>(`select m.id from fleet_organization_memberships m
      join fleet_organizations o on o.id=m.organization_id join users u on u.id=m.user_id
      join users own on own.id=o.created_by join fleet_organization_memberships om on om.organization_id=o.id
        and om.user_id=own.id and om.member_role='owner' and om.ended_at is null
      join sessions ss on ss.user_id=u.id and ss.token_hash=$4 and ss.expires_at>clock_timestamp()
      where m.organization_id=$1 and m.id=$2 and m.user_id=$3 and m.ended_at is null and m.member_role=$5
        and u.status='active' and u.deleted_at is null and u.delete_requested_at is null and u.admin_preview_until is null and u.owner_id is null
        and own.status='active' and own.deleted_at is null and own.delete_requested_at is null and own.admin_preview_until is null
        and own.owner_id is null and own.roles=array['client']::text[]
        and (($5='owner' and u.id=o.created_by and u.roles=array['client']::text[])
          or ($5='mechanic' and u.roles in (array['client']::text[],array['driver']::text[])))`,
      [s.organizationId,s.membershipId,actor.id,sessionHash,s.audience]);
    if(live?.id!==s.membershipId)return disabledTechnicalCapability;
    const owner=s.audience==='owner',r=f.routes,has=(feature:FixtureFeature)=>s.features.includes(feature);
    const features={
      workspace:has('workspace')&&!!r.workspace,
      tasks:has('tasks')&&!!r.taskStore,
      history:owner&&has('history')&&!!r.history,
      replacements:owner&&has('replacements')&&!!r.replacements,
      plan:owner&&has('plan')&&!!r.registry,
      reminders:has('reminders')&&!!r.reminderPreferences,
      calendar:owner&&has('calendar')&&!!f.calendar
    };
    return {enabled:true as const,actorId:actor.id,organizationId:s.organizationId,membershipId:s.membershipId,audience:s.audience,features};
  });
}
export type TechnicalFixtureCapability=Awaited<ReturnType<typeof readTechnicalFixtureCapability>>;
export function requireFixtureRoute(cap:TechnicalFixtureCapability,organizationId:string,pathname:string,method:string){
  if(!cap.enabled||cap.organizationId!==organizationId)throw forbidden();
  const f=cap.features;
  const feature:FixtureFeature|null=pathname.endsWith('/technical-workspace')?'workspace':
    pathname.endsWith('/component-reminder-preferences')?'reminders':
    pathname.endsWith('/technical-history')?'history':pathname.endsWith('/component-replacements')?'replacements':
    pathname.endsWith('/component-service-plan')||pathname.endsWith('/service-revisions')?'plan':
    /\/task\/(?:open|options|events)$/.test(pathname)?'tasks':null;
  if(!feature||!f[feature]||(pathname.endsWith('/task/open')&&cap.audience!=='owner')||
    (method==='POST'&&feature==='plan'&&cap.audience!=='owner'))throw forbidden();
  return feature;
}
