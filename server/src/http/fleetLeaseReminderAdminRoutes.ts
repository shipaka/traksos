import {createHash} from 'node:crypto';
import type {Db} from '../db/index.ts';
import {bad,forbidden,HttpError,type Router,type Ctx} from './router.ts';
import {readFleetLeaseReminderQueueHealth} from '../services/fleetLeaseReminderQueueHealth.ts';

export type LeaseReminderMonitorIdentity=Readonly<{actorId:string;sessionHash:string}>;
export interface LeaseReminderMonitorAuthority{
  // Independent protected production staff allowlist / current role and session
  // proof. Must re-read authoritative policy; never infer from a cached role.
  stillAllowed(identity:LeaseReminderMonitorIdentity):Promise<boolean>;
}
export interface LeaseReminderMonitorBudget{
  consume(actorId:string):Promise<boolean>;
}
export type LeaseReminderAdminOptions={enabled?:boolean;allowProduction?:()=>boolean;
  authority?:LeaseReminderMonitorAuthority;budget?:LeaseReminderMonitorBudget};
const path='/api/admin/fleet/lease-reminder-health';
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
function identity(c:Ctx):LeaseReminderMonitorIdentity{
  const u=c.user,h=c.req.headers.authorization;
  if(!u||!uuid(u.id)||u.status!=='active'||u.owner_id!==null||!Array.isArray(u.roles)||
    u.roles.length!==1||u.roles[0]!=='admin'||typeof h!=='string'||
    !/^Bearer [A-Za-z0-9._~+\/=-]{1,512}$/.test(h))throw forbidden();
  return Object.freeze({actorId:u.id,sessionHash:createHash('sha256').update(h.slice(7)).digest('hex')});
}
async function live(db:Db,i:LeaseReminderMonitorIdentity,authority:LeaseReminderMonitorAuthority){
  try{
    const r=await db.one<{allowed:boolean}>(`select exists(select 1 from sessions s join users u on u.id=s.user_id
      where s.token_hash=$1 and s.user_id=$2::uuid and s.expires_at>clock_timestamp()
        and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
        and u.admin_preview_until is null and u.owner_id is null and u.roles=array['admin']::text[]) as allowed`,
      [i.sessionHash,i.actorId]);
    return r?.allowed===true&&await authority.stillAllowed(i)===true;
  }catch{return false;}
}
/** Default-off unmounted read-only endpoint. No queue mutation, identifiers,
 * arbitrary date/scope filters or raw errors. Standard JSON sender no-store. */
export function registerFleetLeaseReminderAdminRoutes(r:Router,db:Db,o:LeaseReminderAdminOptions={}){
  if(o.enabled!==true)return;
  const production=o.allowProduction,authority=o.authority,budget=o.budget;
  if(db.driver!=='pg'||typeof production!=='function'||typeof authority?.stillAllowed!=='function'||
    typeof budget?.consume!=='function')throw Error('lease reminder monitoring dependencies');
  if(r.match('GET',path))throw Error('lease reminder monitoring route collision');
  const allow=()=>{try{return production()===true;}catch{return false;}};
  async function check(i:LeaseReminderMonitorIdentity){
    if(!allow()||!await live(db,i,authority!)||!allow())throw forbidden();
  }
  r.get(path,['admin'],async(c:Ctx)=>{
    if(!allow())throw forbidden();
    const i=identity(c);
    if(c.query.toString()!==''||c.rawBody!==''||(c.body!=null&&Object.keys(c.body).length>0))
      throw bad('lease_reminder_monitor_query');
    await check(i);
    let admitted=false;
    try{admitted=await budget.consume(i.actorId)===true;}catch{/* deny */}
    if(!admitted)throw new HttpError(429,'lease_reminder_monitor_budget','Повторите запрос позже');
    await check(i);
    const result=await readFleetLeaseReminderQueueHealth(db,allow);
    await check(i);
    if(!result)throw new HttpError(503,'lease_reminder_monitor_unavailable','Статистика недоступна');
    return result;
  });
}
