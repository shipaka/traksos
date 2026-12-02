import {randomUUID} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import type {LeaseReminderPolicy} from '../domain/fleetLeaseReminder.ts';
import type {LeaseCalendarSession} from './fleetLeaseCalendar.ts';

export type LeasePreferenceScope={organizationId:string;authorityEpoch:string;recipientId:string};
export type LeasePreferenceView={revision:string|null;enabled:boolean;leadDays:number[]};
export type LeasePreferenceCommand={expectedRevision:string|null;enabled:boolean;leadDays:number[]};
export interface LeasePreferenceAuthority{
  // Resolve and lock independently approved current scope, in canonical
  // organization -> vehicles -> accounts/session -> preference order.
  // Caller is the authenticated owner, never a request-supplied identity.
  lock(q:Queryable,caller:LeaseCalendarSession):Promise<LeasePreferenceScope|null>;
  stillCurrent(q:Queryable,caller:LeaseCalendarSession,scope:LeasePreferenceScope):Promise<boolean>;
}
type Row={organization_id:string;recipient_id:string;authority_epoch:string;revision:string;enabled:boolean;lead_days:number[]};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const validScope=(s:LeasePreferenceScope)=>!!s&&id(s.organizationId)&&id(s.authorityEpoch)&&uuid(s.recipientId);
function days(v:unknown,enabled:boolean):number[]|null{
  if(!Array.isArray(v)||v.length>12||!v.every(n=>Number.isInteger(n)&&n>=0&&n<=366)||
    new Set(v).size!==v.length||(enabled?v.length===0:v.length!==0))return null;
  return [...v].sort((a,b)=>a-b);
}
function rowValid(r:Row,s:LeasePreferenceScope):boolean{
  return !!r&&r.organization_id===s.organizationId&&r.recipient_id===s.recipientId&&
    id(r.authority_epoch)&&uuid(r.revision)&&typeof r.enabled==='boolean'&&days(r.lead_days,r.enabled)!==null;
}
async function load(q:Queryable,s:LeasePreferenceScope,locked:boolean):Promise<Row|null>{
  const rows=await q.query<Row>(`select organization_id,recipient_id::text,authority_epoch,revision::text,enabled,lead_days
    from fleet_lease_reminder_preferences where organization_id=$1 and recipient_id=$2::uuid`+
    (locked?' for update':''),[s.organizationId,s.recipientId]);
  if(!Array.isArray(rows)||rows.length>1||(rows.length===1&&!rowValid(rows[0]!,s)))throw Error('invalid preference row');
  return rows[0]??null;
}
function visible(r:Row|null,s:LeasePreferenceScope):LeasePreferenceView{
  if(!r||r.authority_epoch!==s.authorityEpoch)return {revision:null,enabled:false,leadDays:[]};
  return {revision:r.revision,enabled:r.enabled,leadDays:[...r.lead_days]};
}
/** Caller MUST already hold canonical scope/recipient locks; no authorization
 * implied by this helper. Old/missing epoch never inherits opt-in. */
export async function readLockedLeaseReminderPolicy(q:Queryable,s:LeasePreferenceScope):Promise<LeaseReminderPolicy>{
  return readLeaseReminderPolicy(q,s,true);
}
/** Internal batch snapshot only. Read-only transaction, independently
 * authorized current scope; never a substitute for locked delivery. */
export async function readLeaseReminderPolicySnapshot(q:Queryable,s:LeasePreferenceScope):Promise<LeaseReminderPolicy>{
  return readLeaseReminderPolicy(q,s,false);
}
async function readLeaseReminderPolicy(q:Queryable,s:LeasePreferenceScope,locked:boolean):Promise<LeaseReminderPolicy>{
  if(!validScope(s))throw Error('invalid preference scope');
  const v=visible(await load(q,s,locked),s);
  return {...s,revision:v.revision??'disabled',enabled:v.enabled,leadDays:v.leadDays};
}
export type LeasePreferenceResult=
  | {status:'saved'|'conflict';value:LeasePreferenceView}
  | {status:'unavailable'};
/** Pure request-bound check, called under canonical locks. Must not open
 * another transaction or derive authorization from the supplied scope. */
export type LeasePreferenceWriteFence=(caller:LeaseCalendarSession,scope:LeasePreferenceScope,expectedRevision:string|null)=>boolean;
/** expectedScope comes from independent server-issued intent/capability,
 * NOT client request fields. Prevent an old command crossing an epoch. */
export async function saveLeaseReminderPreferences(db:Db,caller:LeaseCalendarSession,
  expectedScope:LeasePreferenceScope,command:LeasePreferenceCommand,authority:LeasePreferenceAuthority,writeFence?:LeasePreferenceWriteFence):Promise<LeasePreferenceResult>{
  const unavailable={status:'unavailable'} as const;
  if(db.driver!=='pg'||!caller||!uuid(caller.actorId)||! /^[0-9a-f]{64}$/.test(caller.sessionHash)||
    !validScope(expectedScope)||expectedScope.recipientId!==caller.actorId||!command||
    !(command.expectedRevision===null||uuid(command.expectedRevision))||typeof command.enabled!=='boolean')return unavailable;
  const leadDays=days(command.leadDays,command.enabled);
  if(!leadDays)return unavailable;
  const c={...caller},expected={...expectedScope},wanted=command.expectedRevision,enabled=command.enabled;
  const revision=randomUUID();
  try{
    return await db.tx(async q=>{
      await q.query("set local statement_timeout = '3000ms'");
      await q.query("set local lock_timeout = '1000ms'");
      const s=await authority.lock(q,{...c});
      if(!s||!validScope(s)||s.organizationId!==expected.organizationId||s.authorityEpoch!==expected.authorityEpoch||
        s.recipientId!==expected.recipientId)return unavailable;
      const scope={...s},previous=await load(q,scope,true),view=visible(previous,scope);
      if(await authority.stillCurrent(q,{...c},{...scope})!==true)return unavailable;
      if(writeFence&&writeFence({...c},{...scope},wanted)!==true)return unavailable;
      if(view.revision!==wanted)return {status:'conflict' as const,value:view};
      const params=[scope.organizationId,scope.recipientId,scope.authorityEpoch,revision,enabled,leadDays];
      const sql=previous?`update fleet_lease_reminder_preferences set authority_epoch=$3,revision=$4::uuid,
        enabled=$5,lead_days=$6::int[],updated_at=clock_timestamp()
        where organization_id=$1 and recipient_id=$2::uuid and revision=$7::uuid and authority_epoch=$8`:
        `insert into fleet_lease_reminder_preferences(organization_id,recipient_id,authority_epoch,revision,enabled,lead_days)
          values($1,$2::uuid,$3,$4::uuid,$5,$6::int[]) on conflict do nothing`;
      const rows=await q.query<Row>(sql+' returning organization_id,recipient_id::text,authority_epoch,revision::text,enabled,lead_days',
        previous?[...params,previous.revision,previous.authority_epoch]:params);
      if(!Array.isArray(rows)||rows.length!==1||!rowValid(rows[0]!,scope)||rows[0]!.revision!==revision||
        rows[0]!.authority_epoch!==scope.authorityEpoch||rows[0]!.enabled!==enabled||
        JSON.stringify(rows[0]!.lead_days)!==JSON.stringify(leadDays))throw Error('preference write unconfirmed');
      if(await authority.stillCurrent(q,{...c},{...scope})!==true)throw Error('preference authority changed');
      if(writeFence&&writeFence({...c},{...scope},wanted)!==true)throw Error('preference intent expired or revoked');
      return {status:'saved' as const,value:visible(rows[0]!,scope)};
    });
  }catch{return unavailable;}
}

/** Internal read for authenticated owner settings. Scope never comes from
 * request parameters. The provider must lock canonical scope/account first.
 * Scope is returned only to trusted composition, not the public response.
 */
export async function readLeaseReminderPreferences(db:Db,caller:LeaseCalendarSession,
  authority:LeasePreferenceAuthority):Promise<{scope:LeasePreferenceScope;value:LeasePreferenceView}|null>{
  if(db.driver!=='pg'||!caller||!uuid(caller.actorId)||! /^[0-9a-f]{64}$/.test(caller.sessionHash))return null;
  const c={...caller};
  try{
    return await db.tx(async q=>{
      await q.query("set local statement_timeout = '3000ms'");
      await q.query("set local lock_timeout = '1000ms'");
      const s=await authority.lock(q,{...c});
      if(!s||!validScope(s)||s.recipientId!==c.actorId)return null;
      const scope={...s},value=visible(await load(q,scope,true),scope);
      if(await authority.stillCurrent(q,{...c},{...scope})!==true)return null;
      return {scope,value};
    });
  }catch{return null;}
}
