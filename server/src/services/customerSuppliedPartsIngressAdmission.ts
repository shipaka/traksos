import {createHmac} from 'node:crypto';
import {isIP} from 'node:net';
import type {Db,Queryable} from '../db/index.ts';
import type {PartsIngress,PartsIngressGate} from '../http/customerSuppliedPartsIngress.ts';

type Lane=PartsIngress['lane'];
// Shared fixed-window ceilings across all processes. Provisional values,
// deliberately independent of the order/account and separate from actor quotas.
const quotas:Record<Lane,{global:number;network:number}>={
  capability:{global:600,network:30},read:{global:600,network:30},
  write:{global:180,network:12},photo_upload:{global:60,network:4},photo_read:{global:300,network:20}
};
/** Coarse bounded pseudonymous bucket, not a persisted raw address or stable
 * identity. Collisions intentionally share quota, not permissions. The input
 * must come from the trusted proxy policy, never directly from request headers.
 * For IPv6, the trusted source should supply a canonical /64 representative. */
export function customerPartsNetworkSlot(ip:string,key:Buffer):number{
  if(typeof ip!=='string'||!isIP(ip)||ip.includes('%')||!Buffer.isBuffer(key)||key.length!==32||key.every(b=>b===0))
    throw Error('invalid customer parts ingress identity');
  // Canonicalize textual IPv6 variants through the WHATWG URL serializer.
  const canonical=isIP(ip)===6?new URL('http://['+ip+']/').hostname:ip;
  return createHmac('sha256',key).update('customer-parts-ingress/v1:'+canonical).digest()[0];
}
async function charge(q:Queryable,lane:Lane,slot:number,bucket:string,max:number){
  const row=await q.one<{used:number}>(`insert into customer_parts_ingress_admission(lane,slot,bucket,used)
    values($1,$2,$3::bigint,1)
    on conflict(lane,slot) do update set
      bucket=excluded.bucket,
      used=case when excluded.bucket>customer_parts_ingress_admission.bucket then 1 else customer_parts_ingress_admission.used+1 end
    where excluded.bucket>customer_parts_ingress_admission.bucket
      or (excluded.bucket=customer_parts_ingress_admission.bucket and customer_parts_ingress_admission.used<$4)
    returning used`,[lane,slot,bucket,max]);
  return !!row&&Number.isInteger(row.used)&&row.used>=1&&row.used<=max;
}
/** Durable global/network admission before body consumption. Exactly 257
 * possible rows per lane, independent of unique IP count. Network rejection
 * does not charge global capacity; global rejection rolls back the network
 * charge. Existing account admission remains mandatory after auth. */
export class PgCustomerPartsIngressAdmission {
  private key:Buffer;
  constructor(private db:Db,private ready:()=>boolean,key:Buffer){
    if(db.driver!=='pg'||typeof ready!=='function'||!Buffer.isBuffer(key)||key.length!==32||key.every(b=>b===0))
      throw Error('customer parts ingress unavailable');
    this.key=Buffer.from(key);
  }
  forTrustedNetwork(ip:string):PartsIngressGate{
    let slot:number|null=null;
    try{slot=customerPartsNetworkSlot(ip,this.key);}catch{}
    return {enabled:()=>slot!==null&&this.ready()===true,
      admitBeforeBody:lane=>slot===null?Promise.resolve(false):this.admit(lane,slot)};
  }
  private async admit(lane:Lane,slot:number):Promise<boolean>{
    if(this.ready()!==true||!Object.prototype.hasOwnProperty.call(quotas,lane))return false;
    const cap=quotas[lane];
    // Throwing inside tx is required to roll back a partial quota charge.
    const rejected=new Error('ingress quota rejected');
    try{return await this.db.tx(async q=>{
      const clock=await q.one<{bucket:string}>(`select floor(extract(epoch from clock_timestamp())/60)::bigint::text as bucket`);
      if(!clock||!/^\d{1,15}$/.test(clock.bucket)||this.ready()!==true)throw rejected;
      if(!await charge(q,lane,slot,clock.bucket,cap.network))throw rejected;
      if(!await charge(q,lane,256,clock.bucket,cap.global)||this.ready()!==true)throw rejected;
      return true;
    });}catch{return false;}
  }
}
