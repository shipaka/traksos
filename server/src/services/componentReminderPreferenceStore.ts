import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import {lockFleetDemandMutation} from './fleetDemandMutationGate.ts';
import {active,lockAccounts} from './fleetOrganizationInvitations.ts';
import type {ComponentReminderPreferences} from '../domain/componentReminderPolicy.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const settings=z.object({inboxEnabled:z.boolean(),dateLeadDays:z.array(z.number().int().min(0).max(366)).max(12),
  mileageUpcoming:z.boolean(),mileageReached:z.boolean()}).strict()
  .refine(p=>new Set(p.dateLeadDays).size===p.dateLeadDays.length);
const edit=z.object({expectedRevision:z.number().int().min(0).max(2147483646),preferences:settings}).strict();
type Row={revision:number;preferences:unknown};
export interface ReminderPreferenceAuthority{
  authorize(q:Queryable,actor:AuthUser,organizationId:string,membershipId:string,role:'owner'|'mechanic'):Promise<boolean>;
}
const disabled=()=>({inboxEnabled:false,dateLeadDays:[],mileageUpcoming:false,mileageReached:false});
export function normalizeReminderPreferences(v:unknown):ComponentReminderPreferences{
  const p=settings.safeParse(v);if(!p.success)throw bad('invalid_component_reminder_preferences');
  return {...p.data,dateLeadDays:[...p.data.dateLeadDays].sort((a,b)=>b-a)};
}
async function stored(q:Queryable,org:string,member:string,actor:string){
  const r=await q.one<Row>(`select revision,preferences from fleet_component_reminder_preferences
    where organization_id=$1 and membership_id=$2 and recipient_id=$3`,[org,member,actor]);
  if(!r)return {revision:0,preferences:disabled() as ComponentReminderPreferences};
  if(!Number.isInteger(r.revision)||r.revision<1)throw conflict('invalid_reminder_preference_revision');
  return {revision:r.revision,preferences:normalizeReminderPreferences(r.preferences)};
}
/** Only call after canonical recipient/account and organization locks. */
export async function readLockedComponentReminderConsent(q:Queryable,org:string,member:string,actor:string){
  return (await stored(q,org,member,actor)).preferences;
}
export class ComponentReminderPreferenceStore{
  constructor(private readonly db:Db,private readonly authority:ReminderPreferenceAuthority){}
  private async access(q:Queryable,actor:AuthUser,org:string,write:boolean){
    if(this.db.driver!=='pg'||actor.status!=='active'||!id.safeParse(actor.id).success||!id.safeParse(org).success)throw forbidden();
    if(write){
      await lockFleetDemandMutation(q,org);
      const accounts=await lockAccounts(q,actor.id);if(!active(accounts.get(actor.id)))throw forbidden();
    }
    const m=await q.one<{id:string;role:'owner'|'mechanic'}>(`select m.id,m.member_role as role
      from fleet_organization_memberships m join fleet_organizations o on o.id=m.organization_id
      join users a on a.id=m.user_id join users u on u.id=o.created_by
      join fleet_organization_memberships own on own.organization_id=o.id and own.user_id=u.id
        and own.member_role='owner' and own.ended_at is null
      where o.id=$1 and m.user_id=$2 and m.ended_at is null
      and a.status='active' and a.deleted_at is null and a.delete_requested_at is null and a.admin_preview_until is null and a.owner_id is null
      and u.status='active' and u.deleted_at is null and u.delete_requested_at is null and u.admin_preview_until is null
      and u.owner_id is null and u.roles=array['client']::text[]
      and ((m.member_role='owner' and a.id=o.created_by and a.roles=array['client']::text[])
        or (m.member_role='mechanic' and a.roles in (array['client']::text[],array['driver']::text[])))`,[org,actor.id]);
    if(!m||!id.safeParse(m.id).success||!['owner','mechanic'].includes(m.role)||
      await this.authority.authorize(q,actor,org,m.id,m.role)!==true)throw forbidden();
    return m;
  }
  async read(actor:AuthUser,org:string){
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      const m=await this.access(q,actor,org,false);
      return {organizationId:org,membershipId:m.id,...await stored(q,org,m.id,actor.id)};
    });
  }
  async put(actor:AuthUser,org:string,raw:unknown){
    const p=edit.safeParse(raw);if(!p.success)throw bad('invalid_component_reminder_preferences');
    const preferences=normalizeReminderPreferences(p.data.preferences);
    return this.db.tx(async q=>{
      const m=await this.access(q,actor,org,true),prior=await stored(q,org,m.id,actor.id);
      if(prior.revision!==p.data.expectedRevision)throw conflict('component_reminder_preferences_changed');
      const revision=prior.revision+1;
      await q.query(`insert into fleet_component_reminder_preferences(organization_id,membership_id,recipient_id,revision,preferences)
        values($1,$2,$3,$4,$5::jsonb) on conflict(organization_id,membership_id,recipient_id)
        do update set revision=excluded.revision,preferences=excluded.preferences`,[org,m.id,actor.id,revision,JSON.stringify(preferences)]);
      return {organizationId:org,membershipId:m.id,revision,preferences};
    });
  }
}
