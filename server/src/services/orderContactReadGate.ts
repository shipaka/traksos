import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { resolveOrderContact, type ContactAssignment, type ContactAuthority, type ContactIntent, type ContactPurpose, type OrderContactScope } from '../domain/orderContactPurpose.ts';
import { orderContactEventFields, projectOrderContactEvent, type OrderContactEvent, type ContactActor } from './orderContactLifecycle.ts';

const uuid = z.string().uuid().refine(v=>v===v.toLowerCase());
const epoch = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/);
const purposeSchema = z.enum(['arrival','technical','payment_notice']);
const maxRows = 300; // provisional bounded read; never truncate into a positive result
const maxAssignments = 100;
const eventSchema = z.object({
  order_id:uuid,client_id:uuid,vehicle_id:uuid,scope_epoch:epoch,
  assignment_id:uuid,request_id:uuid,contact_id:uuid,actor_id:uuid,
  role:z.enum(['driver','mechanic','payer']),action:z.enum(['propose','accept','revoke']),
  revision:z.number().int().min(1).max(3),
  expires_ms:z.string().regex(/^(0|[1-9][0-9]*)$/),
  at_ms:z.string().regex(/^(0|[1-9][0-9]*)$/),
}).strict();
const ms = z.number().int().min(0).max(8_640_000_000_000_000);
const sameScope = (a:OrderContactScope,b:OrderContactScope) =>
  a.orderId===b.orderId && a.clientId===b.clientId && a.vehicleId===b.vehicleId && a.scopeEpoch===b.scopeEpoch;
function scopeOf(e:OrderContactEvent):OrderContactScope {
  return {orderId:e.order_id,clientId:e.client_id,vehicleId:e.vehicle_id,scopeEpoch:e.scope_epoch};
}

/** Validate ALL returned events, including old epochs, before projecting.
 * Cross-epoch reuse of an assignment ID cannot revive an earlier consent.
 * Invalid or excessive history returns null, never a partial projection.
 */
export function projectCompleteContactHistory(scope:OrderContactScope,rows:readonly OrderContactEvent[],now:number):ContactAssignment[]|null {
  if(!ms.safeParse(now).success || rows.length>maxRows) return null;
  const seenRequests=new Set<string>();
  const groups=new Map<string,OrderContactEvent[]>();
  for(const raw of rows){
    const parsed=eventSchema.safeParse(raw);
    if(!parsed.success)return null;
    const e=parsed.data;
    const at=Number(e.at_ms),expires=Number(e.expires_ms);
    if(e.order_id!==scope.orderId || !ms.safeParse(at).success ||
       !ms.safeParse(expires).success || at>now || seenRequests.has(e.request_id))return null;
    seenRequests.add(e.request_id);
    const group=groups.get(e.assignment_id)??[];
    group.push(e);groups.set(e.assignment_id,group);
    if(group.length>3 || groups.size>maxAssignments)return null;
  }
  const current:ContactAssignment[]=[];
  for(const group of groups.values()){
    group.sort((a,b)=>a.revision-b.revision);
    const first=group[0];
    if(first.action!=='propose' || first.revision!==1 || first.actor_id!==first.client_id ||
       Number(first.expires_ms)-Number(first.at_ms)>30*86_400_000)return null;
    let previous:OrderContactEvent|undefined;
    for(const e of group){
      if(!sameScope(scopeOf(first),scopeOf(e)) || e.role!==first.role ||
         e.contact_id!==first.contact_id || e.expires_ms!==first.expires_ms)return null;
      if(previous){
        if(e.revision!==previous.revision+1 || Number(e.at_ms)<Number(previous.at_ms) ||
           previous.action==='revoke' || e.action==='propose' ||
           (e.action==='accept' && previous.action!=='propose'))return null;
      }
      if(e.action==='accept' && e.actor_id!==e.contact_id)return null;
      if(e.action==='revoke' && e.actor_id!==e.contact_id && e.actor_id!==e.client_id)return null;
      try{projectOrderContactEvent(e);}catch{return null;}
      previous=e;
    }
    if(first.scope_epoch===scope.scopeEpoch){
      if(!sameScope(scopeOf(first),scope))return null;
      current.push(projectOrderContactEvent(group[group.length-1]));
    }
  }
  // Ambiguity in any live slot invalidates the whole current snapshot.
  const occupied=new Set<string>();
  for(const a of current){
    if(a.state==='revoked')continue;
    if(occupied.has(a.role))return null;
    occupied.add(a.role);
  }
  return current;
}
export interface ContactReadAuthority {
  /** Internal provider MUST validate current session, caller permission for
   * this exact purpose/order (not just general order visibility), canonical
   * scope/epoch, active state and complete eligible contact set. Hold shared
   * locks through commit, including transfer and revocation paths.
   * checkedAt must equal the supplied DB clock sample. No client snapshots.
   */
  authorize(q:Queryable,actor:ContactActor,orderId:string,purpose:ContactPurpose,checkedAt:number):
    Promise<{actorId:string;allowed:boolean;authority:ContactAuthority}|null>;
}
async function clock(q:Queryable):Promise<number>{
  const row=await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::bigint::text as ms');
  if(!row || !/^(0|[1-9][0-9]*)$/.test(row.ms))throw Error('missing contact clock');
  return ms.parse(Number(row.ms));
}
function validProof(p:Awaited<ReturnType<ContactReadAuthority['authorize']>>,actor:ContactActor,orderId:string,at:number):p is NonNullable<typeof p>{
  const a=p?.authority;
  return p?.allowed===true && p.actorId===actor.userId && !!a &&
    a.orderId===orderId && uuid.safeParse(a.clientId).success && uuid.safeParse(a.vehicleId).success &&
    epoch.safeParse(a.scopeEpoch).success && a.current===true && a.complete===true &&
    a.activeOrder===true && a.checkedAt===at && Array.isArray(a.eligible);
}
export class OrderContactReadGate {
  constructor(private db:Db,private authority:ContactReadAuthority){
    if(db.driver!=='pg' || typeof authority?.authorize!=='function')throw Error('canonical PostgreSQL contact read authority required');
  }
  /** Server-internal intent only. Never return to HTTP clients or use as a
   * durable delivery authorization. Revalidate under locks at actual use. */
  async resolve(actor:ContactActor,orderId:string,purpose:ContactPurpose):Promise<ContactIntent|null>{
    if(!uuid.safeParse(actor?.userId).success || !/^[a-f0-9]{64}$/.test(actor.sessionHash) ||
       !uuid.safeParse(orderId).success || !purposeSchema.safeParse(purpose).success)return null;
    return this.db.tx(async q=>{
      await q.query('select pg_advisory_xact_lock(hashtextextended($1, 0))',['order-contact:'+orderId]);
      const start=await clock(q);
      const initial=await this.authority.authorize(q,actor,orderId,purpose,start);
      if(!validProof(initial,actor,orderId,start))return null;
      const rows=await q.query<OrderContactEvent>('select '+orderContactEventFields+
        ' from order_contact_events where order_id=$1 order by assignment_id,revision limit $2',[orderId,maxRows+1]);
      if(rows.length>maxRows)return null;
      const at=await clock(q);
      if(at<start)return null;
      const final=await this.authority.authorize(q,actor,orderId,purpose,at);
      if(!validProof(final,actor,orderId,at) || !sameScope(initial.authority,final.authority))return null;
      const assignments=projectCompleteContactHistory(final.authority,rows,at);
      if(!assignments)return null;
      const intent=resolveOrderContact(final.authority,purpose,assignments,final.authority,at);
      if(!intent)return null;
      const end=await clock(q);
      const selected=assignments.find(a=>a.assignmentId===intent.assignmentId);
      return end>=at && selected && end<selected.expiresAt ? intent:null;
    });
  }
}
