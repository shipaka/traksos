import {createHmac,timingSafeEqual} from 'node:crypto';
import type {Db} from '../db/index.ts';
import {liveLeaseCalendarOwner,type LeaseCalendarSession} from './fleetLeaseCalendar.ts';
import type {LeasePreferenceAuthority,LeasePreferenceScope} from './fleetLeaseReminderPreferences.ts';

export type LeasePreferenceCapability={
  capability:'fleet_lease_reminder_owner';actorId:string;sessionEpoch:string;
  scopeEpoch:string;canEdit:true;validForMs:number;
};
export type LeasePreferenceCapabilityOptions={
  key:Buffer;deploymentId:string;ttlMs:number;now:()=>number;allow:()=>boolean;
};
export type LeasePreferenceCapabilityBinding={sessionEpoch:string;scopeEpoch:string};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const valid=(c:LeaseCalendarSession,s:LeasePreferenceScope)=>!!c&&uuid(c.actorId)&&hex(c.sessionHash)&&
  !!s&&id(s.organizationId)&&id(s.authorityEpoch)&&s.recipientId===c.actorId;
const time=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const eq=(a:string,b:unknown)=>hex(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));

/** Presentation capability only. Never accepted as sole authorization.
 * A dedicated stable key and trusted monotonic clock are required.
 * Both pseudonyms are session- and deployment-specific; no raw scope or
 * session digest leaves the service. */
export function createFleetLeasePreferenceCapability(db:Db,authority:LeasePreferenceAuthority,o:LeasePreferenceCapabilityOptions){
  if(db.driver!=='pg'||typeof authority?.lock!=='function'||typeof authority?.stillCurrent!=='function'||
    !Buffer.isBuffer(o?.key)||o.key.length!==32||!id(o.deploymentId)||!Number.isSafeInteger(o.ttlMs)||
    o.ttlMs<1000||o.ttlMs>30_000||typeof o.now!=='function'||typeof o.allow!=='function')
    throw Error('lease preference capability configuration');
  const key=Buffer.from(o.key),deployment=o.deploymentId,ttl=o.ttlMs,clock=o.now,allow=o.allow;
  function derive(c:LeaseCalendarSession,s:LeasePreferenceScope):LeasePreferenceCapabilityBinding{
    const digest=(domain:string,input:unknown)=>createHmac('sha256',key)
      .update(domain+'\0').update(JSON.stringify(input)).digest('hex');
    return {sessionEpoch:digest('traksos:lease-ui-session:v1',[deployment,c.actorId,c.sessionHash]),
      scopeEpoch:digest('traksos:lease-ui-scope:v1',[deployment,c.actorId,c.sessionHash,s.organizationId,s.authorityEpoch,s.recipientId])};
  }
  return {
    /** Pure exact-match helper for the future request scope fence. Must be
     * used with canonical current scope and independent intent/CAS checks. */
    matches(c:LeaseCalendarSession,s:LeasePreferenceScope,b:LeasePreferenceCapabilityBinding):boolean{
      try{
        if(allow()!==true||!valid(c,s)||!b)return false;
        const expected=derive(c,s);
        return eq(expected.sessionEpoch,b.sessionEpoch)&&eq(expected.scopeEpoch,b.scopeEpoch);
      }catch{return false;}
    },
    async read(caller:LeaseCalendarSession):Promise<LeasePreferenceCapability|null>{
      try{
        if(allow()!==true||!caller||!uuid(caller.actorId)||!hex(caller.sessionHash))return null;
        const c=Object.freeze({...caller}),start=clock();
        if(!time(start))return null;
        const scope=await db.tx(async q=>{
          await q.query("set local statement_timeout = '3000ms'");
          await q.query("set local lock_timeout = '1000ms'");
          const raw=await authority.lock(q,c);
          if(!raw||!valid(c,raw)||allow()!==true)return null;
          const s=Object.freeze({...raw});
          return await authority.stillCurrent(q,c,s)===true&&allow()===true?s:null;
        });
        if(!scope||!await liveLeaseCalendarOwner(db,c)||allow()!==true)return null;
        const end=clock();
        if(!time(end)||end<start||end-start>=ttl)return null;
        return {capability:'fleet_lease_reminder_owner',actorId:c.actorId,
          ...derive(c,scope),canEdit:true,validForMs:ttl-(end-start)};
      }catch{return null;}
    }
  };
}
