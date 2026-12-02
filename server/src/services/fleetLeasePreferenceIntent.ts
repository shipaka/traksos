import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import type {Db} from '../db/index.ts';
import type {LeasePreferenceIntentAuthority} from '../http/fleetLeaseReminderPreferenceRoutes.ts';
import type {LeaseCalendarSession} from './fleetLeaseCalendar.ts';
import {readLeaseReminderPreferences,type LeasePreferenceScope,type LeasePreferenceAuthority} from './fleetLeaseReminderPreferences.ts';

const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const validCaller=(c:LeaseCalendarSession)=>!!c&&uuid(c.actorId)&&typeof c.sessionHash==='string'&&/^[0-9a-f]{64}$/.test(c.sessionHash);
const validRevision=(r:unknown)=>r===null||uuid(r);
const validScope=(s:LeasePreferenceScope,c:LeaseCalendarSession)=>!!s&&id(s.organizationId)&&id(s.authorityEpoch)&&s.recipientId===c.actorId;
const same=(a:LeasePreferenceScope,b:LeasePreferenceScope)=>a.organizationId===b.organizationId&&a.authorityEpoch===b.authorityEpoch&&a.recipientId===b.recipientId;
const HEADER=25,TOTAL=57;
export type LeasePreferenceIntentOptions={
  key:Buffer;deploymentId:string;ttlMs:number;now:()=>number;allow:()=>boolean;
};
/**
 * Stateless opaque intent, not an authorization grant. Uses the existing
 * locked canonical preference reader on issue AND resolve. The route and
 * save service must still revalidate live authority and CAS independently.
 */
export function createFleetLeasePreferenceIntent(db:Db,authority:LeasePreferenceAuthority,
  options:LeasePreferenceIntentOptions):LeasePreferenceIntentAuthority{
  if(db.driver!=='pg'||typeof authority?.lock!=='function'||typeof authority?.stillCurrent!=='function'||
    !Buffer.isBuffer(options?.key)||options.key.length!==32||!id(options.deploymentId)||
    !Number.isSafeInteger(options.ttlMs)||options.ttlMs<1000||options.ttlMs>300_000||
    typeof options.now!=='function'||typeof options.allow!=='function')throw Error('lease preference intent configuration');
  const key=Buffer.from(options.key),deployment=options.deploymentId,ttl=options.ttlMs,clock=options.now,allow=options.allow;
  function now(){const n=clock();if(!Number.isSafeInteger(n)||n<0)throw Error('invalid intent clock');return n;}
  function mac(h:Buffer,c:LeaseCalendarSession,s:LeasePreferenceScope,r:string|null){
    return createHmac('sha256',key).update('traksos:lease-preference-intent:v1\0')
      .update(h).update(JSON.stringify([deployment,c.actorId,c.sessionHash,s.organizationId,s.authorityEpoch,s.recipientId,r])).digest();
  }
  function fresh(issued:number,t:number){return issued<=t&&t-issued<ttl;}
  function parse(intent:string){
    if(typeof intent!=='string'||!/^[A-Za-z0-9_-]{76}$/.test(intent))return null;
    const raw=Buffer.from(intent,'base64url');
    if(raw.length!==TOTAL||raw[0]!==1||raw.toString('base64url')!==intent)return null;
    const issued=Number(raw.readBigUInt64BE(1));
    return Number.isSafeInteger(issued)&&fresh(issued,now())?raw:null;
  }
  function verifyBound(c:LeaseCalendarSession,s:LeasePreferenceScope,intent:string,r:string|null):boolean{
    try{
      if(allow()!==true||!validCaller(c)||!validScope(s,c)||!validRevision(r))return false;
      const raw=parse(intent);
      return !!raw&&timingSafeEqual(raw.subarray(HEADER),mac(raw.subarray(0,HEADER),c,s,r));
    }catch{return false;}
  }
  return {
    verifyBound,
    async issue(caller,scope,revision){
      try{
        if(allow()!==true||!validCaller(caller)||!validScope(scope,caller)||!validRevision(revision))return null;
        const c={...caller},s={...scope};
        const start=now(),current=await readLeaseReminderPreferences(db,c,authority);
        if(!current||!same(current.scope,s)||current.value.revision!==revision||allow()!==true)return null;
        const t=now();if(!fresh(start,t))return null;
        const h=Buffer.alloc(HEADER);h[0]=1;h.writeBigUInt64BE(BigInt(t),1);randomBytes(16).copy(h,9);
        return Buffer.concat([h,mac(h,c,s,revision)]).toString('base64url');
      }catch{return null;}
    },
    async resolve(caller,intent,revision){
      try{
        if(allow()!==true||!validCaller(caller)||!validRevision(revision)||!parse(intent))return null;
        const c={...caller},current=await readLeaseReminderPreferences(db,c,authority);
        if(!current||current.value.revision!==revision||!verifyBound(c,current.scope,intent,revision))return null;
        return {...current.scope};
      }catch{return null;}
    },
  };
}
