import type {Queryable} from '../db/index.ts';
import {planFleetLeaseReminders,sameLeaseReminder,type LeaseReminderSnapshot} from '../domain/fleetLeaseReminder.ts';
import type {LeaseReminderBatchScope,LeaseReminderBatchSource} from './fleetLeaseReminderBatch.ts';
import type {LeaseReminderAuthority} from './fleetLeaseReminderInbox.ts';
import {reserveFleetLeaseReminderReceipt} from './fleetLeaseReminderReceipt.ts';
import {readLeaseReminderPolicySnapshot,readLockedLeaseReminderPolicy} from './fleetLeaseReminderPreferences.ts';
import {decodeLeasePreferenceApproval,equalLeasePreferenceApproval,leasePreferenceApprovalColumns,
  type LeasePreferenceApproval,type LeasePreferenceApprovalRow} from './fleetLeasePreferenceGrantPolicy.ts';
import type {LeasePreferenceOrganizationBoundary} from './fleetLeasePreferenceOwnerAuthority.ts';

type Evidence={snapshot:LeaseReminderSnapshot['snapshot'];vehicles:LeasePreferenceApproval['vehicles']};
export interface LeaseReminderGrantEvidenceSource{
  // Independent worker authorization and complete current legal/contract/
  // vehicle epoch proof. Never use the ledger's own claims as evidence.
  // For locked delivery acquire remaining canonical source/vehicle locks
  // after organization + grant, before account/membership/preference.
  read(q:Queryable,approval:LeasePreferenceApproval,locked:boolean):Promise<Evidence|null>;
  // Recheck the same complete evidence, approval and live delivery policy
  // without acquiring new/reversed locks. No external I/O or fake session.
  stillCurrent(q:Queryable,approval:LeasePreferenceApproval,evidence:Readonly<Evidence>,locked:boolean):Promise<boolean>;
}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
async function grant(q:Queryable,s:LeaseReminderBatchScope,locked:boolean){
  const rows=await q.query<LeasePreferenceApprovalRow>('select '+leasePreferenceApprovalColumns+
    ' from fleet_lease_preference_grants where organization_id=$1::uuid and recipient_id=$2::uuid '+
    'and revoked_at is null limit 2'+(locked?' for update':''),[s.organizationId,s.recipientId]);
  return Array.isArray(rows)&&rows.length===1?decodeLeasePreferenceApproval(rows[0],{actorId:s.recipientId},s.organizationId):null;
}
async function account(q:Queryable,s:LeaseReminderBatchScope,locked:boolean){
  const rows=await q.query<{actor_id:string}>('select id::text as actor_id from users where id=$1::uuid '+
    "and status='active' and deleted_at is null and delete_requested_at is null and admin_preview_until is null "+
    "and owner_id is null and roles=array['client']::text[]"+(locked?' for update':''),[s.recipientId]);
  return Array.isArray(rows)&&rows.length===1&&rows[0]?.actor_id===s.recipientId;
}
async function day(q:Queryable){
  const r=await q.one<{day:string}>("select to_char(clock_timestamp() at time zone 'Europe/Moscow','YYYY-MM-DD') as day");
  return typeof r?.day==='string'?r.day:null;
}
function copyEvidence(raw:Evidence|null,a:LeasePreferenceApproval):Readonly<Evidence>|null{
  if(!raw?.snapshot||raw.snapshot.organizationId!==a.organizationId||raw.snapshot.authorityEpoch!==a.authorityEpoch||
    raw.snapshot.coverage!=='complete'||!Array.isArray(raw.vehicles)||raw.vehicles.length!==a.vehicles.length||
    !Array.isArray(raw.snapshot.revisions)||raw.snapshot.revisions.length>5000)return null;
  const expected=new Map(a.vehicles.map(v=>[v.vehicleId,v.vehicleEpoch])),seen=new Set<string>();
  for(const v of raw.vehicles){
    if(!v||seen.has(v.vehicleId)||expected.get(v.vehicleId)!==v.vehicleEpoch||!expected.has(v.vehicleId))return null;
    seen.add(v.vehicleId);
  }
  if(raw.snapshot.revisions.some(r=>!r||!expected.has(r.vehicleId)))return null;
  return Object.freeze({vehicles:Object.freeze(a.vehicles.map(v=>Object.freeze({...v}))),
    snapshot:Object.freeze({...raw.snapshot,revisions:Object.freeze(raw.snapshot.revisions.map(r=>Object.freeze({...r})))})});
}
type Held={approval:LeasePreferenceApproval;evidence:Readonly<Evidence>;view:LeaseReminderSnapshot};
/** Trusted worker composition only. Not a scheduler or live provider.
 * Planning uses read-only snapshot; delivery locks exact current scope and
 * rechecks after receipt+inbox write in the same transaction. No session is
 * invented for an offline recipient. */
export function createFleetLeaseReminderGrantBinding(boundary:Pick<LeasePreferenceOrganizationBoundary,'lockOrganization'|'membership'>,
  source:LeaseReminderGrantEvidenceSource,allow:()=>boolean):{source:LeaseReminderBatchSource;authority:LeaseReminderAuthority}{
  if(typeof boundary?.lockOrganization!=='function'||typeof boundary?.membership!=='function'||
    typeof source?.read!=='function'||typeof source?.stillCurrent!=='function'||typeof allow!=='function')
    throw Error('lease reminder grant binding dependencies');
  const held=new WeakMap<Queryable,Held>();
  const gate=()=>allow()===true;
  async function current(q:Queryable,a:LeasePreferenceApproval,e:Readonly<Evidence>,locked:boolean){
    if(!gate()||!await account(q,a,locked)||
      await boundary.membership(q,a.organizationId,a.recipientId,locked)!==a.membershipId||
      await source.stillCurrent(q,a,e,locked)!==true||!gate())return false;
    const final=await grant(q,a,false);
    return !!final&&equalLeasePreferenceApproval(final,a)&&await day(q)===e.snapshot.asOf&&gate();
  }
  async function read(q:Queryable,s:LeaseReminderBatchScope,locked:boolean):Promise<LeaseReminderSnapshot|null>{
    held.delete(q);
    if(!s||!uuid(s.organizationId)||!uuid(s.recipientId)||!gate())return null;
    if(locked){
      await q.query("set local statement_timeout = '3000ms'");
      await q.query("set local lock_timeout = '1000ms'");
      if(await boundary.lockOrganization(q,s.organizationId,s.recipientId)!==true)return null;
    }
    const a=await grant(q,s,locked);
    if(!a||!gate())return null;
    const e=copyEvidence(await source.read(q,a,locked),a);
    if(!e||!await current(q,a,e,locked))return null;
    const scope={organizationId:a.organizationId,recipientId:a.recipientId,authorityEpoch:a.authorityEpoch};
    const policy=await (locked?readLockedLeaseReminderPolicy:readLeaseReminderPolicySnapshot)(q,scope);
    const view={snapshot:e.snapshot,policy};
    if(planFleetLeaseReminders(view).status!=='complete'||!await current(q,a,e,locked))return null;
    if(locked)held.set(q,{approval:a,evidence:e,view:{snapshot:e.snapshot,policy:{...policy,leadDays:[...policy.leadDays]}}});
    return view;
  }
  return {
    source:{read:(q,s)=>read(q,s,false)},
    authority:{
      readLocked:(q,s)=>read(q,s,true),
      async reserve(q,candidate){
        const h=held.get(q);
        if(!h||!gate()||!planFleetLeaseReminders(h.view).candidates.some(c=>sameLeaseReminder(c,candidate)))
          throw Error('lease reminder candidate not locked');
        return reserveFleetLeaseReminderReceipt(q,candidate);
      },
      async stillCurrent(q,candidate){
        const h=held.get(q);
        if(!h||!await current(q,h.approval,h.evidence,true))return false;
        const policy=await readLockedLeaseReminderPolicy(q,{organizationId:h.approval.organizationId,
          recipientId:h.approval.recipientId,authorityEpoch:h.approval.authorityEpoch});
        const plan=planFleetLeaseReminders({snapshot:h.evidence.snapshot,policy});
        return plan.status==='complete'&&plan.candidates.some(c=>sameLeaseReminder(c,candidate))&&
          await current(q,h.approval,h.evidence,true);
      }
    }
  };
}
