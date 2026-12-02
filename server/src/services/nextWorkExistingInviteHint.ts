import type {Db, Queryable} from '../db/index.ts';
import {readNextWorkOrdinaryEvidence} from './nextWorkOrdinaryInviteProof.ts';

export interface InviteHintScope {
  readonly performerId:string;
  readonly completedOrderId:string;
  /** Internal SHA-256 of the authenticated bearer, never a body/query field. */
  readonly sessionHash:string;
}
export interface InviteHintPolicy {
  enabled:boolean;
  completionWindowMs:number;
  maxLocationAgeMs:number;
  maxHintLeaseMs:number;
  termsVersion:string;
}
export interface InviteHintAuthority {
  /** Mandatory current session, performer role, opt-in and canonical eligibility
   * for this exact already-invited dispatch. Use the same transaction, with
   * read-only checks and canonical lock order. Never infer delivery from sent_at. */
  mayShow(q:Queryable,scope:InviteHintScope,dispatchId:string,orderId:string):Promise<boolean>;
}
export type InviteHint = {kind:'hidden'} | {kind:'existing_invite'; expiresAtMs:number};
const hidden=():InviteHint=>({kind:'hidden'});
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const bounded=(n:number,max:number)=>Number.isSafeInteger(n)&&n>0&&n<=max;
export function validInviteHintPolicy(p:InviteHintPolicy):boolean{
  return p?.enabled===true&&bounded(p.completionWindowMs,86400000)&&bounded(p.maxLocationAgeMs,300000)&&
    bounded(p.maxHintLeaseMs,60000)&&typeof p.termsVersion==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(p.termsVersion);
}

/** Read-only candidate for an already existing ordinary invitation.
 * No push, no inbox insertion, no new offer or acceptance. All publication
 * reads use the same canonical ordinary evidence as the residual gate,
 * including exact consent revision, session and stored position deadlines. */
export class NextWorkExistingInviteHint {
  constructor(private readonly db:Db,private readonly authority:InviteHintAuthority,
    private readonly policy:InviteHintPolicy){}
  async read(scope:InviteHintScope):Promise<InviteHint>{
    const p=Object.freeze({...this.policy});
    if(this.db.driver!=='pg'||!validInviteHintPolicy(p)||!uuid(scope.performerId)||
      !uuid(scope.completedOrderId)||typeof scope.sessionHash!=='string'||
      !/^[0-9a-f]{64}$/.test(scope.sessionHash))return hidden();
    const x=Object.freeze({...scope});
    const unchanged=()=>this.policy.enabled===true&&this.policy.completionWindowMs===p.completionWindowMs&&
      this.policy.maxLocationAgeMs===p.maxLocationAgeMs&&this.policy.maxHintLeaseMs===p.maxHintLeaseMs&&
      this.policy.termsVersion===p.termsVersion;
    try{
      return await this.db.tx(async q=>{
        const read=(d:string|null,o:string|null)=>readNextWorkOrdinaryEvidence(q,x,d,o,p.maxLocationAgeMs,p);
        const first=await read(null,null);
        if(!first||!unchanged())return hidden();
        // Pin the presentation cap to the very first database observation.
        // Later rereads must never extend the hint, even for an unchanged invite.
        const cap=first.now+p.maxHintLeaseMs;
        const until=Math.min(first.expires,cap);
        if(!Number.isSafeInteger(cap)||!Number.isSafeInteger(until)||until<=first.now)return hidden();
        const authorized=()=>this.authority.mayShow(q,x,first.dispatchId,first.orderId);
        if(await authorized()!==true||!unchanged())return hidden();
        const stable=(r:Awaited<ReturnType<typeof read>>,previous:number)=>!!r&&r.dispatchId===first.dispatchId&&
          r.orderId===first.orderId&&r.basis===first.basis&&r.expires===first.expires&&
          r.now>=previous&&r.now<until&&unchanged();
        const second=await read(first.dispatchId,first.orderId);
        if(!second||!stable(second,first.now))return hidden();
        if(await authorized()!==true||!unchanged())return hidden();
        const final=await read(first.dispatchId,first.orderId);
        if(!stable(final,second.now))return hidden();
        // This is a conservative lease at the last DB read, not a proof of
        // physical delivery or future authority. HTTP and UI still recheck.
        return {kind:'existing_invite',expiresAtMs:until};
      });
    }catch{return hidden();}
  }
}
