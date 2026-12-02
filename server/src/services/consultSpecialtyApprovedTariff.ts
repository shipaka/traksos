import {createHash} from 'node:crypto';
import type {ApprovedConsultTariff} from './consultSpecialtyQuotePolicy.ts';

const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
  (Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
export const consultTariffAuditId=(x:unknown):x is string=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const specialty=(x:unknown):x is string=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,63}$/.test(x)&&!['constructor','prototype','__proto__','consult','tow'].includes(x);
const amount=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<=2147483647;
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));

/** Deterministic digest of the complete raw canonical pricing JSON, not the
 * merged default settings or a second tariff list. Shared with the future
 * privileged approval writer. Invalid/non-JSON/oversized snapshots fail closed. */
export function consultPricingDigest(input:unknown):string|null{
  let nodes=0;
  function canonical(x:unknown,depth:number):string{
    if(++nodes>10000||depth>32)throw new Error('pricing_snapshot_limit');
    if(x===null||typeof x==='boolean'||typeof x==='string'||(typeof x==='number'&&Number.isFinite(x))){
      if(typeof x==='string'&&x.length>65536)throw new Error('pricing_snapshot_string_limit');
      return JSON.stringify(x);
    }
    if(Array.isArray(x)){
      if(x.length>10000||Object.keys(x).length!==x.length)throw new Error('pricing_snapshot_array_invalid');
      return '['+Array.from(x,v=>canonical(v,depth+1)).join(',')+']';
    }
    if(!record(x))throw new Error('pricing_snapshot_invalid');
    const keys=Object.keys(x).sort();
    if(keys.some(k=>k.length>256))throw new Error('pricing_snapshot_key_limit');
    return '{'+keys.map(k=>JSON.stringify(k)+':'+canonical(x[k],depth+1)).join(',')+'}';
  }
  try{
    if(!record(input))return null;
    const value=canonical(input,0);
    if(Buffer.byteLength(value,'utf8')>524288)return null;
    return createHash('sha256').update('traksos:consult-pricing:v1\n').update(value).digest('hex');
  }catch{return null;}
}

export type ConsultTariffApprovalConfig=Readonly<{
  enabled?:boolean;
  /** Explicit approved canonical performer specialty IDs; no default registry. */
  specialties:readonly string[];
  /** Explicitly authorized release approvers, not all admin accounts. */
  approvers:readonly string[];
}>;
export function consultTariffApprovalConfig(c:ConsultTariffApprovalConfig):{registry:Set<string>;approvers:Set<string>}|null{
  if(c.enabled!==true||!Array.isArray(c.specialties)||!c.specialties.length||c.specialties.length>128||
    !c.specialties.every(specialty)||new Set(c.specialties).size!==c.specialties.length||
    !Array.isArray(c.approvers)||!c.approvers.length||c.approvers.length>128||
    !c.approvers.every(uuid)||new Set(c.approvers).size!==c.approvers.length)return null;
  return {registry:new Set(c.specialties),approvers:new Set(c.approvers)};
}
export function consultSpecialtyPrices(snapshot:unknown,registry:ReadonlySet<string>):Record<string,number>|null{
  if(!record(snapshot)||!record(snapshot.consult))return null;
  const consult=snapshot.consult;
  if(consult.specialtyEnabled!==true||!record(consult.specialtyPrices))return null;
  const entries=Object.entries(consult.specialtyPrices);
  if(!entries.length||entries.length>registry.size||entries.some(([k,v])=>!registry.has(k)||!amount(v)))return null;
  return Object.fromEntries(entries) as Record<string,number>;
}
type AuditRow={id:string;action:string;actor_id:string|null;data:unknown};
const noTariff:ApprovedConsultTariff=async()=>null;

/** Reads the existing settings and audit_log under the same pricing advisory
 * lock as SettingsService.set. Approval is an independent privileged audit
 * event, not an ordinary settings.update. No price or approval is manufactured.
 * The future approve/revoke writer MUST use this same lock, protect its event
 * namespace, and bind to the latest settings.update and exact snapshot digest.
 * Do not enable until audit immutability and writer privileges are enforced. */
export function approvedConsultTariffFromSettings(c:ConsultTariffApprovalConfig):ApprovedConsultTariff{
  const config=consultTariffApprovalConfig(c);
  if(!config)return noTariff;
  const {registry,approvers}=config;
  return async(q,snapshot,requested)=>{
    const prices=consultSpecialtyPrices(snapshot,registry);
    if(!prices||!registry.has(requested)||!Object.hasOwn(prices,requested))return null;
    const digest=consultPricingDigest(snapshot);
    if(!digest)return null;
    await q.query('select pg_advisory_xact_lock(hashtext($1))',['traksos-settings:pricing']);
    const stored=await q.one<{value:unknown}>("select value from settings where key='pricing' for share");
    if(!stored||consultPricingDigest(stored.value)!==digest)return null;
    const update=await q.one<{id:string}>("select id::text from audit_log where action='settings.update' and target='pricing' order by id desc limit 1 for share");
    if(!update||!consultTariffAuditId(update.id))return null;
    const approval=await q.one<AuditRow>("select id::text,action,actor_id,data from audit_log where action in ('consult.tariff.approved','consult.tariff.revoked') and target='pricing' order by id desc limit 1 for share");
    if(!approval||!consultTariffAuditId(approval.id)||BigInt(approval.id)<=BigInt(update.id)||
       approval.action!=='consult.tariff.approved'||!uuid(approval.actor_id)||!approvers.has(approval.actor_id)||
       !record(approval.data)||!exact(approval.data,['settingsAuditId','pricingDigest'])||
       approval.data.settingsAuditId!==update.id||approval.data.pricingDigest!==digest)return null;
    // The independently configured approver must still have canonical active
    // admin authority. Staff preview and deletion accounts cannot approve.
    const actor=await q.one<{id:string}>("select id from users where id=$1 and status='active' and roles=array['admin']::text[] and owner_id is null and admin_preview_until is null and delete_requested_at is null and deleted_at is null for share",[approval.actor_id]);
    if(actor?.id!==approval.actor_id)return null;
    return {enabled:true,revision:'consult-audit:'+approval.id,specialties:Object.freeze(prices)};
  };
}
