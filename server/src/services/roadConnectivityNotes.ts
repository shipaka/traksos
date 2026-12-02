import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, HttpError, notFound } from '../http/router.ts';

export type ConnectivityPolicy = Readonly<{maxAgeMs: number; maxNotesPerOrder: number; shareWithPerformer?: boolean}>;
export type RoadNote = Readonly<{
  schema: 1; id: string; accountId: string; orderId: string;
  observation: 'weak'|'none'|'restored'; source: 'user_report'; observedAt: string;
}>;
type Receipt = {status:'recorded'; recordedAt:string; note:RoadNote};
type Actor = {id:string; owner_id:string|null; roles:string[]; status:string};
export type RoadCustomerOrder = {performer_id:string|null; client_id:string; created_by:string; vehicle_id:string|null; service:string; status:string};
type Stored = {observation:RoadNote['observation']; observed_at:Date|string; recorded_at:Date|string};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ACTIVE = new Set(['awaiting_owner','searching','accepted','en_route','arrived','working','awaiting_confirmation','no_performer']);
const ROAD = new Set(['electric','diag','air','autonomy','tyre','hydraulics','tow']);
export function validConnectivityPolicy(p:ConnectivityPolicy):boolean {
  return !!p && Number.isSafeInteger(p.maxAgeMs) && p.maxAgeMs>0 &&
    Number.isSafeInteger(p.maxNotesPerOrder) && p.maxNotesPerOrder>0 && p.maxNotesPerOrder<=1000 && (p.shareWithPerformer===undefined||typeof p.shareWithPerformer==='boolean');
}
function validUtc(v:unknown):v is string {
  return typeof v==='string' && v.length===24 && Number.isFinite(Date.parse(v)) &&
    new Date(v).toISOString()===v;
}
export function decodeRoadNote(raw:unknown, accountId:string, orderId:string):RoadNote {
  if (!raw || typeof raw!=='object' || Array.isArray(raw)) throw bad('bad_road_note');
  const v=raw as Record<string,unknown>;
  if (!uuid.test(accountId)||!uuid.test(orderId)||Object.keys(v).length!==7||
    v.schema!==1||typeof v.id!=='string'||!uuid.test(v.id)||
    v.accountId!==accountId||v.orderId!==orderId||v.source!=='user_report'||
    (v.observation!=='weak'&&v.observation!=='none'&&v.observation!=='restored')||
    !validUtc(v.observedAt)) throw bad('bad_road_note','Некорректная отметка связи');
  return {schema:1,id:v.id,accountId,orderId,source:'user_report',
    observation:v.observation,observedAt:v.observedAt};
}
function receipt(note:RoadNote,row:Stored):Receipt {
  if(row.observation!==note.observation ||
    new Date(row.observed_at).toISOString()!==note.observedAt)
    throw conflict('road_note_id_conflict','Ключ уже использован для другой отметки');
  return {status:'recorded',recordedAt:new Date(row.recorded_at).toISOString(),note};
}
export class RoadConnectivityNotes {
  private policy:ConnectivityPolicy;
  constructor(private db:Db,policy:ConnectivityPolicy,private now:()=>Date=()=>new Date()) {
    if(db.driver!=='pg'||!validConnectivityPolicy(policy))throw new Error('Invalid road connectivity configuration');
    this.policy={...policy};
  }
  async authorizeCustomer(q:Queryable,accountId:string,orderId:string,sessionHash:string):Promise<RoadCustomerOrder> {
    if(!uuid.test(orderId)||!uuid.test(accountId))throw notFound();
    if(!/^[a-f0-9]{64}$/.test(sessionHash))throw new HttpError(401,'unauthorized');
    // Keep order, live identity, membership and session stable until commit.
    // Order writes and fleet transfers acquire compatible row locks; Db.tx
    // retries PostgreSQL deadlocks without publishing a premature receipt.
    const order=await q.one<RoadCustomerOrder>(
      'select performer_id,client_id,created_by,vehicle_id,service,status from orders where id=$1 for update',[orderId]);
    if(!order)throw notFound();
    const actor=await q.one<Actor>(`select u.id,u.owner_id,u.roles,u.status
      from users u join sessions s on s.user_id=u.id
      where u.id=$1 and s.token_hash=$2 and s.expires_at>now()
        and u.deleted_at is null and (u.admin_preview_until is null or u.admin_preview_until>now())
      for share of u,s`,[accountId,sessionHash]);
    if(!actor||actor.status!=='active')throw new HttpError(401,'unauthorized');
    if(actor.roles.some(role=>['admin','moderator','insurer'].includes(role)))throw forbidden();
    if(order.client_id===actor.id && actor.roles.includes('client') &&
      !actor.roles.includes('driver') && !actor.owner_id)return order;
    if(order.created_by===actor.id && actor.roles.includes('driver') && actor.owner_id===order.client_id) {
      // Same current creator/vehicle relationship as the canonical order ACL.
      const vehicle=await q.one(`select id from vehicles where owner_id=$1 and driver_id=$2
        and ($3::uuid is null or id=$3::uuid) limit 1 for share`,
        [order.client_id,actor.id,order.vehicle_id]);
      if(vehicle)return order;
    }
    throw forbidden('Нет доступа к этой заявке');
  }
  /** Lock the exact current vehicle/owner link for new observations and
   * disclosure. Legacy orders without a vehicle retain their existing ACL.
   * Historical private receipt recovery deliberately does not use this gate. */
  async currentVehicleScope(q:Queryable,order:RoadCustomerOrder):Promise<boolean>{
    if(!order.vehicle_id)return true;
    return !!await q.one('select id from vehicles where id=$1 and owner_id=$2 for share',
      [order.vehicle_id,order.client_id]);
  }
  async capability(accountId:string,orderId:string,sessionHash:string) {
    return this.db.tx(async q=>{
      const order=await this.authorizeCustomer(q,accountId,orderId,sessionHash);
      return {enabled:ROAD.has(order.service)&&ACTIVE.has(order.status)&&await this.currentVehicleScope(q,order),maxAgeMs:this.policy.maxAgeMs};
    });
  }
  async lookupReceipt(accountId:string,orderId:string,sessionHash:string,requestId:string) {
    if(!uuid.test(requestId))throw bad('bad_road_note');
    return this.db.tx(async q=>{
      await this.authorizeCustomer(q,accountId,orderId,sessionHash);
      const row=await q.one<Stored>(`select observation,observed_at,recorded_at
        from road_connectivity_notes where order_id=$1 and account_id=$2 and request_id=$3`,
        [orderId,accountId,requestId]);
      if(!row)return {status:'not_recorded' as const};
      const note:RoadNote={schema:1,id:requestId,accountId,orderId,source:'user_report',
        observation:row.observation,observedAt:new Date(row.observed_at).toISOString()};
      return receipt(note,row);
    });
  }
  async record(accountId:string,orderId:string,sessionHash:string,raw:unknown):Promise<Receipt> {
    const note=decodeRoadNote(raw,accountId,orderId);
    // Return only after Db.tx commits. No order changes or dispatch side effects.
    return this.db.tx(async q=>{
      const order=await this.authorizeCustomer(q,accountId,orderId,sessionHash);
      const existing=await q.one<Stored>(`select observation,observed_at,recorded_at
        from road_connectivity_notes where order_id=$1 and account_id=$2 and request_id=$3`,
        [orderId,accountId,note.id]);
      // Exact replay remains possible after order completion or expiry, but
      // never after revocation of the authenticated user's current access.
      if(existing)return receipt(note,existing);
      if(!ROAD.has(order.service)||!ACTIVE.has(order.status)||!await this.currentVehicleScope(q,order))
        throw conflict('road_note_order_closed','Для этой заявки новые отметки недоступны');
      const now=this.now();
      const age=now.getTime()-Date.parse(note.observedAt);
      if(!Number.isFinite(age)||age<0||age>this.policy.maxAgeMs)
        throw bad('road_note_stale','Проверьте время устройства и срок отправки');
      const count=await q.one<{n:number}>(
        'select count(*)::int as n from road_connectivity_notes where order_id=$1',[orderId]);
      if(!count||!Number.isSafeInteger(count.n)||count.n>=this.policy.maxNotesPerOrder)
        throw conflict('road_note_limit','Достигнут лимит отметок заявки');
      const row=await q.one<Stored>(`insert into road_connectivity_notes
        (order_id,account_id,request_id,observation,observed_at,recorded_at)
        values($1,$2,$3,$4,$5,$6) returning observation,observed_at,recorded_at`,
        [orderId,accountId,note.id,note.observation,note.observedAt,now]);
      if(!row)throw new Error('Missing inserted road note');
      return receipt(note,row);
    });
  }
}
