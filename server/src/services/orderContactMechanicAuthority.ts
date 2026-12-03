import {createHash} from 'node:crypto';
import type {Queryable} from '../db/index.ts';
import {lockOrg,lockAccounts,owner,active} from './fleetOrganizationInvitations.ts';
import type {OrderContactScope,ContactAuthority,ContactPurpose} from '../domain/orderContactPurpose.ts';
import {orderContactEventFields,type ContactActor,type ContactLifecycleAuthority,type OrderContactCommand,type OrderContactEvent} from './orderContactLifecycle.ts';
import {projectCompleteContactHistory,type ContactReadAuthority} from './orderContactReadGate.ts';

export const contactId=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export const contactActor=(a:ContactActor)=>contactId(a?.userId)&&typeof a.sessionHash==='string'&&/^[a-f0-9]{64}$/.test(a.sessionHash);
const gen=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const optionalGen=(v:unknown):v is string=>v==='0'||gen(v);
const services=['electric','diag','air','autonomy','tyre','hydraulics','tow'];
const stages=['accepted','en_route','arrived','working'];
type Root={order_id:string;client_id:string;vehicle_id:string;status:string;service:string;
  order_generation:string;vehicle_generation:string;owner_generation:string};
type Org={organization_id:string;owner_membership_id:string;org_generation:string;owner_membership_generation:string};
type Grant={membership_id:string;scope_id:string;user_id:string;membership_generation:string;scope_generation:string};
type AccountVersion={id:string;generation:string;name:string|null};
export type MechanicCandidate={contactId:string;membershipId:string;scopeId:string;name:string};
export type MechanicProof={actorId:string;viewer:'owner'|'mechanic';organizationId:string;scope:OrderContactScope;
  candidates:MechanicCandidate[];activeOrder:boolean};
export interface MechanicContactAuthority {
  /** Caller holds the common order advisory lock. No network I/O in this proof. */
  current(q:Queryable,a:ContactActor,orderId:string,allowInactive?:boolean):Promise<MechanicProof|null>;
}
export const sameMechanicProof=(a:MechanicProof,b:MechanicProof)=>
  a.actorId===b.actorId&&a.viewer===b.viewer&&a.organizationId===b.organizationId&&
  a.scope.orderId===b.scope.orderId&&a.scope.clientId===b.scope.clientId&&a.scope.vehicleId===b.scope.vehicleId&&
  a.scope.scopeEpoch===b.scope.scopeEpoch&&a.activeOrder===b.activeOrder&&
  JSON.stringify(a.candidates)===JSON.stringify(b.candidates);
function name(v:string|null){
  if(typeof v!=='string')return 'Механик';
  const s=v.replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,100);
  return s||'Механик';
}
async function liveSession(q:Queryable,a:ContactActor){
  return q.one<{id:string}>(`select u.id::text as id from public.users u join public.sessions s on s.user_id=u.id
    where u.id=$1 and s.token_hash=$2 and s.expires_at>clock_timestamp() and u.status='active'
      and u.owner_id is null and u.roles in (array['client']::text[],array['driver']::text[])
      and u.deleted_at is null and u.delete_requested_at is null and u.admin_preview_until is null
    for share of u,s`,[a.userId,a.sessionHash]);
}
async function organization(q:Queryable,ownerId:string):Promise<Org|null>{
  const rows=await q.query<Org>(`select o.id::text as organization_id,m.id::text as owner_membership_id,
    o.contact_scope_generation::text as org_generation,m.contact_scope_generation::text as owner_membership_generation
    from public.fleet_organizations o join public.fleet_organization_memberships m
      on m.organization_id=o.id and m.user_id=o.created_by and m.member_role='owner' and m.ended_at is null
    where o.created_by=$1 order by o.id limit 2`,[ownerId]);
  if(rows.length!==1)return null;
  const r=rows[0];
  return contactId(r.organization_id)&&contactId(r.owner_membership_id)&&gen(r.org_generation)&&gen(r.owner_membership_generation)?r:null;
}
/** Role-specific epoch shared by ALL eligible mechanics for one order. Selection
 * of a different target cannot manufacture a different epoch or a second slot.
 * Existing organization and vehicle scope registry is authoritative; no legacy
 * driver-owner link grants mechanic access. All active scoped candidates are
 * locked and included, with historical watermarks to prevent grant ABA. */
export function createMechanicContactAuthority(verifiedDeployment:(q:Queryable)=>Promise<boolean>):MechanicContactAuthority{
  if(typeof verifiedDeployment!=='function')throw Error('mechanic contact release gate required');
  return {async current(q,a,orderId,allowInactive=false){
    if(!contactActor(a)||!contactId(orderId))return null;
    try{
      if(await verifiedDeployment(q)!==true)return null;
      const hint=await q.one<{client_id:string;vehicle_id:string}>('select client_id::text,vehicle_id::text from public.orders where id=$1',[orderId]);
      if(!hint||!contactId(hint.client_id)||!contactId(hint.vehicle_id))return null;
      const org=await organization(q,hint.client_id);if(!org)return null;
      // Existing #345 writers lock org before vehicle and sorted accounts.
      await lockOrg(q,org.organization_id);
      const root=await q.one<Root>(`select o.id::text as order_id,o.client_id::text,o.vehicle_id::text,o.status,o.service,
        o.contact_scope_generation::text as order_generation,v.contact_scope_generation::text as vehicle_generation,
        u.contact_scope_generation::text as owner_generation
        from public.orders o join public.vehicles v on v.id=o.vehicle_id and v.owner_id=o.client_id
        join public.users u on u.id=o.client_id where o.id=$1 for share of o,v`,[orderId]);
      if(!root||root.order_id!==orderId||root.client_id!==hint.client_id||root.vehicle_id!==hint.vehicle_id||
        ![root.order_generation,root.vehicle_generation,root.owner_generation].every(gen))return null;
      const activeOrder=stages.includes(root.status)&&services.includes(root.service);
      if(!allowInactive&&!activeOrder)return null;
      const grants=await q.query<Grant>(`select m.id::text as membership_id,s.id::text as scope_id,m.user_id::text,
        m.contact_scope_generation::text as membership_generation,s.contact_scope_generation::text as scope_generation
        from public.fleet_organization_vehicle_scopes s join public.fleet_organization_memberships m on m.id=s.membership_id
        where m.organization_id=$1 and m.member_role='mechanic' and m.ended_at is null
          and s.vehicle_id=$2 and s.legacy_owner_id=$3 and s.revoked_at is null and s.invalidated_at is null
        order by m.user_id,s.id limit 21 for share of m,s`,[org.organization_id,root.vehicle_id,root.client_id]);
      if(grants.length>20||grants.some(g=>![g.membership_id,g.scope_id,g.user_id].every(contactId)||
        ![g.membership_generation,g.scope_generation].every(gen)||g.user_id===root.client_id)||
        new Set(grants.map(g=>g.user_id)).size!==grants.length)return null;
      const isOwner=a.userId===root.client_id;
      if(!isOwner&&!grants.some(g=>g.user_id===a.userId))return null;
      const accountIds=[root.client_id,...grants.map(g=>g.user_id)].sort();
      const accounts=await lockAccounts(q,...accountIds);
      await owner(q,org.organization_id,accounts.get(root.client_id));
      if((await liveSession(q,a))?.id!==a.userId)return null;
      const versions=await q.query<AccountVersion>('select id::text,contact_scope_generation::text as generation,name from public.users where id=any($1::uuid[]) order by id for share',[accountIds]);
      if(versions.length!==accountIds.length||versions.some((v,i)=>v.id!==accountIds[i]||!gen(v.generation)))return null;
      const byId=new Map(versions.map(v=>[v.id,v]));
      // Root owner was not locked when root read: compare locked generation.
      if(byId.get(root.client_id)?.generation!==root.owner_generation)return null;
      const candidates:MechanicCandidate[]=[];
      for(const g of grants){
        const u=accounts.get(g.user_id);
        if(active(u)&&u.owner_id===null&&u.roles.length===1&&['client','driver'].includes(u.roles[0])){
          const v=byId.get(g.user_id)!;
          candidates.push({contactId:g.user_id,membershipId:g.membership_id,scopeId:g.scope_id,name:name(v.name)});
        }
      }
      if(!isOwner&&!candidates.some(c=>c.contactId===a.userId))return null;
      const lastOrg=await organization(q,root.client_id);
      if(!lastOrg||JSON.stringify(lastOrg)!==JSON.stringify(org))return null;
      const water=await q.one<{org:string;member:string;grant:string}>(`select
        coalesce((select max(contact_scope_generation) from public.fleet_organizations where created_by=$1),0)::text as org,
        coalesce((select max(contact_scope_generation) from public.fleet_organization_memberships where organization_id=$2),0)::text as member,
        coalesce((select max(contact_scope_generation) from public.fleet_organization_vehicle_scopes where vehicle_id=$3),0)::text as grant`,
        [root.client_id,org.organization_id,root.vehicle_id]);
      if(!water||![water.org,water.member,water.grant].every(optionalGen))return null;
      // All scoped accounts, even currently inactive, participate in the hash.
      // Names are display-only and never authority or an input to the epoch.
      const digest=createHash('sha256').update(JSON.stringify(['mechanic-v1',orderId,root.client_id,root.vehicle_id,
        root.order_generation,root.vehicle_generation,root.owner_generation,org,water,
        grants.map(g=>[g.membership_id,g.scope_id,g.user_id,g.membership_generation,g.scope_generation,byId.get(g.user_id)!.generation])])).digest('hex');
      if(await verifiedDeployment(q)!==true||(await liveSession(q,a))?.id!==a.userId)return null;
      return {actorId:a.userId,viewer:isOwner?'owner':'mechanic',organizationId:org.organization_id,
        scope:{orderId,clientId:root.client_id,vehicleId:root.vehicle_id,scopeEpoch:'mechanic-v1:'+digest},candidates,activeOrder};
    }catch(e){
      // Let the DB transaction retry its serialization/deadlock errors.
      if(['40P01','40001'].includes((e as {code?:string})?.code??''))throw e;
      return null;
    }
  }};
}
export async function contactDbClock(q:Queryable){
  const r=await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::bigint::text as ms');
  if(typeof r?.ms!=='string'||!/^[1-9][0-9]{0,15}$/.test(r.ms))throw Error('contact clock unavailable');
  const at=Number(r.ms);if(!Number.isSafeInteger(at)||at>8_640_000_000_000_000)throw Error('contact clock unavailable');
  return at;
}
export async function completeContactEvents(q:Queryable,scope:OrderContactScope,at:number){
  const rows=await q.query<OrderContactEvent>('select '+orderContactEventFields+
    ' from public.order_contact_events where order_id=$1 order by assignment_id,revision limit $2',[scope.orderId,301]);
  const assignments=projectCompleteContactHistory(scope,rows,at);
  return assignments?{rows,assignments}:null;
}
/** Actual T2 writer and T3 internal purpose resolver use the same canonical set. */
export function mechanicContactAdapters(authority:MechanicContactAuthority):{
  lifecycle:ContactLifecycleAuthority;read:ContactReadAuthority;
}{
  return {
    lifecycle:{async authorize(q,a,c:OrderContactCommand){
      if(c.role!=='mechanic'||!contactId(c.contactId))return null;
      const p=await authority.current(q,a,c.orderId,c.action==='revoke');
      if(!p||p.scope.scopeEpoch!==c.scopeEpoch||!p.candidates.some(x=>x.contactId===c.contactId))return null;
      if(c.action==='propose'?p.viewer!=='owner':c.action==='accept'?p.viewer!=='mechanic'||a.userId!==c.contactId:
        p.viewer!=='owner'&&a.userId!==c.contactId)return null;
      const h=await completeContactEvents(q,p.scope,await contactDbClock(q));
      if(!h)return null;
      // Preserve room for terminal withdrawal. Exact historical replay does
      // not consume another event; canonical T2 still checks its full identity.
      const prior=h.rows.some(e=>e.request_id===c.requestId);
      if(!prior){
        const groups=new Set(h.rows.map(e=>e.assignment_id));
        if(c.action==='propose'&&(h.rows.length>297||groups.size>=100))return null;
        if(c.action==='accept'&&h.rows.length>298)return null;
        if(c.action==='revoke'&&h.rows.length>=300)return null;
      }
      return {actorId:a.userId,allowed:true,scope:p.scope};
    }},
    read:{async authorize(q,a,orderId,purpose:ContactPurpose,checkedAt){
      if(purpose!=='technical'||!Number.isSafeInteger(checkedAt)||checkedAt<0)return null;
      const p=await authority.current(q,a,orderId);
      if(!p||p.viewer!=='owner'||!p.activeOrder)return null;
      const proof:ContactAuthority={...p.scope,current:true,complete:true,activeOrder:true,checkedAt,
        eligible:p.candidates.map(c=>({contactId:c.contactId,role:'mechanic'}))};
      return {actorId:a.userId,allowed:true,authority:proof};
    }}
  };
}
