import type {Db,Queryable} from '../db/index.ts';
import type {OrderContactScope} from '../domain/orderContactPurpose.ts';
import {orderContactEventFields,type ContactActor,type OrderContactEvent} from './orderContactLifecycle.ts';
import {projectCompleteContactHistory} from './orderContactReadGate.ts';

export interface DriverViewProof {
  actorId:string; scope:OrderContactScope; driverId:string; viewer:'owner'|'driver';
}
export interface ContactDriverViewAuthority {
  /** Live read-only permission, under the canonical scope locks. */
  authorize(q:Queryable,actor:ContactActor,orderId:string):Promise<DriverViewProof|null>;
}
export type DriverContactView = {
  orderId:string; scopeEpoch:string; contactId:string; viewer:'owner'|'driver';
  state:'empty'|'pending'|'accepted'|'expired'; assignmentId:string|null;
  revision:0|1|2; expiresAt:number|null;
  canPropose:boolean; canAccept:boolean; canRevoke:boolean;
};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function validDriverViewProof(p:DriverViewProof|null,a:ContactActor,orderId:string):p is DriverViewProof {
  return !!p&&p.actorId===a.userId&&p.scope?.orderId===orderId&&uuid(p.scope.clientId)&&
    uuid(p.scope.vehicleId)&&typeof p.scope.scopeEpoch==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(p.scope.scopeEpoch)&&
    uuid(p.driverId)&&p.driverId!==p.scope.clientId&&
    (p.viewer==='owner'?a.userId===p.scope.clientId:p.viewer==='driver'&&a.userId===p.driverId);
}
export function sameDriverViewProof(a:DriverViewProof,b:DriverViewProof){
  return a.actorId===b.actorId&&a.viewer===b.viewer&&a.driverId===b.driverId&&
    a.scope.orderId===b.scope.orderId&&a.scope.clientId===b.scope.clientId&&
    a.scope.vehicleId===b.scope.vehicleId&&a.scope.scopeEpoch===b.scope.scopeEpoch;
}
async function clock(q:Queryable):Promise<number>{
  const r=await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::bigint::text as ms');
  if(typeof r?.ms!=='string'||!/^(0|[1-9][0-9]{0,15})$/.test(r.ms))throw Error('invalid contact clock');
  const n=Number(r.ms);if(!Number.isSafeInteger(n)||n>8_640_000_000_000_000)throw Error('invalid contact clock');
  return n;
}
/** Shared pure projection; caller supplies current locked proof and DB clock. */
export function projectDriverContactView(proof:DriverViewProof,rows:readonly OrderContactEvent[],at:number):DriverContactView|null{
  const assignments=projectCompleteContactHistory(proof.scope,rows,at);
  if(!assignments)return null;
  const active=assignments.filter(x=>x.role==='driver'&&x.state!=='revoked');
  if(active.length>1)return null;
  const slot=active[0];
  const base={orderId:proof.scope.orderId,scopeEpoch:proof.scope.scopeEpoch,contactId:proof.driverId,viewer:proof.viewer};
  // Assigned driver sees only their own invitation, not an empty owner control.
  if(!slot)return proof.viewer==='owner'?{...base,state:'empty',assignmentId:null,revision:0,expiresAt:null,
    canPropose:true,canAccept:false,canRevoke:false}:null;
  if(slot.contactId!==proof.driverId||(slot.revision!==1&&slot.revision!==2)||
     (slot.state!=='pending'&&slot.state!=='accepted'))return null;
  const expired=slot.expiresAt<=at;
  return {...base,state:expired?'expired':slot.state,assignmentId:slot.assignmentId,
    revision:slot.revision,expiresAt:slot.expiresAt,canPropose:false,
    canAccept:!expired&&slot.state==='pending'&&proof.viewer==='driver',canRevoke:true};
}
/** Candidate only. No public mount, delivery, or implicit permission grant. */
export class OrderContactDriverView {
  constructor(private db:Db,private authority:ContactDriverViewAuthority,private enabled=false){
    if(db.driver!=='pg'||typeof authority?.authorize!=='function')throw Error('canonical PostgreSQL driver view authority required');
  }
  async read(actor:ContactActor,orderId:string):Promise<DriverContactView|null>{
    if(this.enabled!==true||!uuid(actor?.userId)||typeof actor.sessionHash!=='string'||
      !/^[a-f0-9]{64}$/.test(actor.sessionHash)||!uuid(orderId))return null;
    const a={userId:actor.userId,sessionHash:actor.sessionHash};
    try {
      return await this.db.tx(async q=>{
        await q.query('select pg_advisory_xact_lock(hashtextextended($1, 0))',['order-contact:'+orderId]);
        const start=await clock(q);
        const initial=await this.authority.authorize(q,{...a},orderId);
        if(!validDriverViewProof(initial,a,orderId))return null;
        const pinned=structuredClone(initial);
        const rows=await q.query<OrderContactEvent>('select '+orderContactEventFields+
          ' from order_contact_events where order_id=$1 order by assignment_id,revision limit $2',[orderId,301]);
        if(rows.length>300)return null;
        const final=await this.authority.authorize(q,{...a},orderId);
        if(!validDriverViewProof(final,a,orderId)||!sameDriverViewProof(pinned,final))return null;
        const at=await clock(q);
        if(at<start)return null;
        return projectDriverContactView(final,rows,at);
      });
    }catch{return null;}
  }
}
