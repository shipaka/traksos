import {createHmac} from 'node:crypto';
import {isIP} from 'node:net';
import type {Db,Queryable} from '../db/index.ts';
import type {MiniAnnotationRouteOptions} from './miniReportAnnotationRoutes.ts';

type RateInput=Parameters<MiniAnnotationRouteOptions['rateAllowed']>[0];
export type MiniAdmissionAction=RateInput['action'];
type Dimension='global'|'network'|'credential';
const QUOTAS:Record<MiniAdmissionAction,{global:number;network:number;credential:number}>={
  append:{global:180,network:30,credential:12},
  history:{global:300,network:40,credential:20},
  upload:{global:60,network:10,credential:5},
  read:{global:180,network:30,credential:15},
  revoke:{global:120,network:20,credential:8},
};
const SLOT_COUNT=1024;
const hash=/^[a-f0-9]{64}$/;
export function isMiniAdmissionAction(value:unknown):value is MiniAdmissionAction{
  return typeof value==='string'&&Object.hasOwn(QUOTAS,value);
}
// Trusted proxy policy must choose the actual client address; never parse
// untrusted forwarding headers here. Canonicalize mapped IPv4 and aggregate
// IPv6 to /64 to avoid trivial address rotation within the same subnet.
export function miniAdmissionNetwork(ip:string):string|null{
  if(typeof ip!=='string'||ip.length>64||ip.includes('%'))return null;
  if(isIP(ip)===4)return 'v4:'+ip;
  if(isIP(ip)!==6)return null;
  const canonical=new URL('http://['+ip+']/').hostname.slice(1,-1);
  const parts=canonical.split('::');
  const left=parts[0]?parts[0].split(':'):[];
  const right=parts.length===2&&parts[1]?parts[1].split(':'):[];
  const words=parts.length===2?[...left,...Array(8-left.length-right.length).fill('0'),...right]:left;
  if(words.length!==8)return null;
  const v=words.map(w=>parseInt(w,16));
  if(v.some(n=>!Number.isInteger(n)||n<0||n>65535))return null;
  if(v.slice(0,5).every(n=>n===0)&&v[5]===65535)
    return 'v4:'+[(v[6]>>8),v[6]&255,v[7]>>8,v[7]&255].join('.');
  return 'v6:'+v.slice(0,4).map(n=>n.toString(16)).join(':')+'/64';
}
function validKey(key:Buffer):boolean{
  return Buffer.isBuffer(key)&&key.length===32&&!key.every(b=>b===0);
}
function slot(key:Buffer,dimension:Dimension,value:string):number{
  return createHmac('sha256',key).update('mini-annotation-admission/v1\0'+dimension+'\0'+value)
    .digest().readUInt16BE(0)%SLOT_COUNT;
}
async function charge(q:Queryable,action:MiniAdmissionAction,dimension:Dimension,slotId:number,bucket:string,max:number){
  const row=await q.one<{used:number}>(`insert into mini_annotation_admission(action,dimension,slot,bucket,used)
    values($1,$2,$3,$4::bigint,1)
    on conflict(action,dimension,slot) do update set
      bucket=excluded.bucket,
      used=case when excluded.bucket>mini_annotation_admission.bucket then 1 else mini_annotation_admission.used+1 end
    where excluded.bucket>mini_annotation_admission.bucket
      or (excluded.bucket=mini_annotation_admission.bucket and mini_annotation_admission.used<$5)
    returning used`,[action,dimension,slotId,bucket,max]);
  return !!row&&Number.isInteger(row.used)&&row.used>=1&&row.used<=max;
}
/** Two mandatory stages. Before body parsing, global+network admission
 * charges even requests with missing/invalid credentials. The existing
 * registrar callback charges a credential slot after syntax checks and
 * before account resolution. It never grants access. No raw address,
 * credential hash, report ID or user ID stored in the quota table. */
export class PgMiniAnnotationAdmission{
  private readonly key:Buffer;
  constructor(private readonly db:Db,private readonly ready:()=>boolean,key:Buffer){
    if(db.driver!=='pg'||typeof ready!=='function'||!validKey(key))
      throw Error('mini annotation admission unavailable');
    this.key=Buffer.from(key);
  }
  private enabled(){return this.db.driver==='pg'&&this.ready()===true;}
  private async attempt(action:MiniAdmissionAction,charges:{dimension:Dimension;slotId:number;max:number}[]){
    const rejected=new Error('mini annotation admission rejected');
    try{
      if(!this.enabled()||!isMiniAdmissionAction(action))return false;
      return await this.db.tx(async q=>{
        const row=await q.one<{bucket:string}>(`select floor(extract(epoch from clock_timestamp())/60)::bigint::text as bucket`);
        if(!row||!/^\d{1,15}$/.test(row.bucket)||!this.enabled())throw rejected;
        for(const c of charges){
          if(!await charge(q,action,c.dimension,c.slotId,row.bucket,c.max))throw rejected;
        }
        if(!this.enabled())throw rejected;
        return true;
      });
    }catch{return false;}
  }
  async admitBeforeBody(action:MiniAdmissionAction,trustedIp:string):Promise<boolean>{
    if(!isMiniAdmissionAction(action))return false;
    const network=miniAdmissionNetwork(trustedIp);if(!network)return false;
    const cap=QUOTAS[action];
    // All callers acquire network then global; denied second charge rolls
    // back the first. No per-request rows or unbounded attacker-key growth.
    return this.attempt(action,[
      {dimension:'network',slotId:slot(this.key,'network',network),max:cap.network},
      {dimension:'global',slotId:0,max:cap.global},
    ]);
  }
  readonly rateAllowed:MiniAnnotationRouteOptions['rateAllowed']=async input=>{
    if(!input||!isMiniAdmissionAction(input.action)||!hash.test(input.credentialHash)||
      !miniAdmissionNetwork(input.ip))return false;
    return this.attempt(input.action,[{dimension:'credential',
      slotId:slot(this.key,'credential',input.credentialHash),max:QUOTAS[input.action].credential}]);
  };
}
