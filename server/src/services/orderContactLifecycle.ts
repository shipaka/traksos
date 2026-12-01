import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden } from '../http/router.ts';
import type { ContactAssignment, ContactRole, ContactPurpose, OrderContactScope } from '../domain/orderContactPurpose.ts';

const uuid = z.string().uuid().refine(v => v === v.toLowerCase());
const epoch = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/);
const millis = z.number().int().min(0).max(8_640_000_000_000_000);
const common = { orderId: uuid, scopeEpoch: epoch, assignmentId: uuid, requestId: uuid,
  contactId: uuid, role: z.enum(['driver', 'mechanic', 'payer']) };
const command = z.discriminatedUnion('action', [
  z.object({ ...common, action: z.literal('propose'), expectedRevision: z.literal(0), expiresAt: millis }).strict(),
  z.object({ ...common, action: z.literal('accept'), expectedRevision: z.literal(1) }).strict(),
  z.object({ ...common, action: z.literal('revoke'), expectedRevision: z.union([z.literal(1), z.literal(2)]) }).strict(),
]);
export type OrderContactCommand = z.infer<typeof command>;
export interface ContactActor { userId: string; sessionHash: string }
export interface ContactLifecycleAuthority {
  /**
   * Mandatory canonical provider: validate live session and account, exact
   * order/vehicle/client/epoch, actor and purpose-specific target eligibility.
   * For propose/accept, require active order, verified consent-aware target
   * discovery (no arbitrary account enumeration), and current assignment rights.
   * For revoke, allow the contact to withdraw even after eligibility expires.
   * Lock shared canonical rows through commit, including transfer/revocation
   * paths; never derive authority from this contact store or client payload.
   */
  authorize(q: Queryable, actor: ContactActor, c: OrderContactCommand): Promise<{
    scope: OrderContactScope; actorId: string; allowed: boolean;
  } | null>;
}
type Action = OrderContactCommand['action'];
export type OrderContactEvent = {
  order_id: string; client_id: string; vehicle_id: string; scope_epoch: string;
  assignment_id: string; request_id: string; contact_id: string; role: ContactRole;
  actor_id: string; action: Action; revision: number; expires_ms: string; at_ms: string;
};
export const orderContactEventFields = 'order_id,client_id,vehicle_id,scope_epoch,assignment_id,request_id,contact_id,role,actor_id,action,revision,expires_ms::text,at_ms::text';
const purpose: Record<ContactRole, ContactPurpose> = {driver:'arrival',mechanic:'technical',payer:'payment_notice'};
const maxLifetime = 30 * 86_400_000; // provisional policy, not an entitlement
function exact(e: OrderContactEvent, s: OrderContactScope, c: OrderContactCommand) {
  return e.order_id===s.orderId && e.client_id===s.clientId && e.vehicle_id===s.vehicleId &&
    e.scope_epoch===s.scopeEpoch && e.assignment_id===c.assignmentId &&
    e.contact_id===c.contactId && e.role===c.role;
}
function numeric(raw: string): number {
  if(typeof raw!=='string' || !/^(0|[1-9][0-9]*)$/.test(raw))throw Error('invalid contact event time');
  return millis.parse(Number(raw));
}
async function clock(q: Queryable) {
  const r=await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::bigint::text as ms');
  if(!r)throw Error('missing contact clock');
  return numeric(r.ms);
}
// An acknowledgement is historical, not a current authorization or delivery receipt.
const ack = (e: OrderContactEvent) => ({ assignmentId:e.assignment_id, requestId:e.request_id,
  recordedRevision:e.revision, recordedAction:e.action });
export function parseOrderContactCommand(raw: unknown): OrderContactCommand {
  const p=command.safeParse(raw);
  if(!p.success)throw bad('contact_command_invalid');
  return p.data;
}
/** Projection of latest events in the exact current epoch. Never an ACL.
 * The caller must supply a complete bounded read and recheck canonical rights.
 */
export function projectOrderContactEvent(e: OrderContactEvent): ContactAssignment {
  const at=numeric(e.at_ms), expiresAt=numeric(e.expires_ms);
  if(!['driver','mechanic','payer'].includes(e.role) ||
     (e.action==='propose'?e.revision!==1:e.action==='accept'?e.revision!==2:
       e.action==='revoke'?![2,3].includes(e.revision):true) ||
     (e.action!=='revoke' && at>=expiresAt))throw Error('invalid contact event');
  return {orderId:e.order_id,clientId:e.client_id,vehicleId:e.vehicle_id,scopeEpoch:e.scope_epoch,
    assignmentId:e.assignment_id,revision:e.revision,contactId:e.contact_id,role:e.role,expiresAt,
    state:e.action==='propose'?'pending':e.action==='accept'?'accepted':'revoked',
    consent:e.action==='accept'?{contactId:e.contact_id,assignmentId:e.assignment_id,revision:e.revision,
      purpose:purpose[e.role],acceptedAt:at,revoked:false}:null};
}
export class OrderContactLifecycle {
  constructor(private db: Db, private authority: ContactLifecycleAuthority) {
    if(db.driver!=='pg' || typeof authority?.authorize!=='function')throw Error('canonical PostgreSQL contact authority required');
  }
  async execute(actor: ContactActor, raw: unknown) {
    const c=parseOrderContactCommand(raw);
    if(!uuid.safeParse(actor?.userId).success || !/^[a-f0-9]{64}$/.test(actor.sessionHash))throw forbidden();
    return this.db.tx(async q => {
      await q.query('select pg_advisory_xact_lock(hashtextextended($1, 0))',['order-contact:'+c.orderId]);
      const proof=await this.authority.authorize(q,actor,c);
      const s=proof?.scope;
      if(proof?.allowed!==true || proof.actorId!==actor.userId || !s ||
         s.orderId!==c.orderId || s.scopeEpoch!==c.scopeEpoch ||
         !uuid.safeParse(s.clientId).success || !uuid.safeParse(s.vehicleId).success)throw forbidden();
      const owner=actor.userId===s.clientId, target=actor.userId===c.contactId;
      if(c.action==='propose'?!owner:c.action==='accept'?!target:!owner&&!target)throw forbidden();

      const prior=await q.one<OrderContactEvent>('select '+orderContactEventFields+' from order_contact_events where order_id=$1 and request_id=$2',
        [c.orderId,c.requestId]);
      if(prior){
        if(!exact(prior,s,c) || prior.actor_id!==actor.userId || prior.action!==c.action ||
           prior.revision!==c.expectedRevision+1 ||
           (c.action==='propose' && numeric(prior.expires_ms)!==c.expiresAt))throw conflict('contact_request_conflict');
        return ack(prior);
      }
      const latest=await q.one<OrderContactEvent>('select '+orderContactEventFields+' from order_contact_events where order_id=$1 and assignment_id=$2 order by revision desc limit 1',
        [c.orderId,c.assignmentId]);
      const now=await clock(q);
      let expiresAt: number;
      if(c.action==='propose'){
        if(latest || c.expiresAt<=now || c.expiresAt-now>maxLifetime)throw conflict('contact_proposal_conflict');
        const occupied=await q.one<{occupied:boolean}>(`select exists(select 1 from
          (select distinct on (assignment_id) action, expires_ms from order_contact_events
           where order_id=$1 and scope_epoch=$2 and role=$3 order by assignment_id, revision desc) x
           where action<>'revoke') as occupied`,[c.orderId,s.scopeEpoch,c.role]);
        if(occupied?.occupied!==false)throw conflict('contact_slot_occupied');
        expiresAt=c.expiresAt;
      }else{
        if(!latest || !exact(latest,s,c) || latest.revision!==c.expectedRevision)throw conflict('contact_revision_conflict');
        const state=projectOrderContactEvent(latest);
        expiresAt=state.expiresAt;
        if(c.action==='accept' && (state.state!=='pending' || expiresAt<=now))throw conflict('contact_not_pending');
        if(c.action==='revoke' && state.state==='revoked')throw conflict('contact_already_revoked');
      }
      // Check the canonical session again after all reads; provider retains locks.
      const last=await this.authority.authorize(q,actor,c);
      if(last?.allowed!==true || last.actorId!==actor.userId || last.scope.orderId!==s.orderId ||
         last.scope.clientId!==s.clientId || last.scope.vehicleId!==s.vehicleId ||
         last.scope.scopeEpoch!==s.scopeEpoch)throw forbidden();
      const at=await clock(q);
      if(at<now || (c.action!=='revoke' && at>=expiresAt))throw conflict('contact_clock_or_expiry');
      const e=await q.one<OrderContactEvent>(`insert into order_contact_events
        (order_id,client_id,vehicle_id,scope_epoch,assignment_id,request_id,contact_id,role,actor_id,action,revision,expires_ms,at_ms)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning `+orderContactEventFields,
        [s.orderId,s.clientId,s.vehicleId,s.scopeEpoch,c.assignmentId,c.requestId,c.contactId,c.role,
          actor.userId,c.action,c.expectedRevision+1,expiresAt,at]);
      if(!e)throw Error('contact event not recorded');
      return ack(e);
    });
  }
}
