import {createHmac,timingSafeEqual} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {liveLeaseCalendarOwner,type LeaseCalendarAuthority,type LeaseCalendarScope,type LeaseCalendarSession} from './fleetLeaseCalendar.ts';

export type LeaseCalendarCapabilityOptions={key:Buffer;deploymentId:string;ttlMs:number;now:()=>number;allow:()=>boolean};
export type LeaseCalendarCapability={capability:'fleet_lease_calendar_owner';actorId:string;sessionEpoch:string;
  scopeEpoch:string;today:string;validForMs:number};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const valid=(c:LeaseCalendarSession)=>!!c&&uuid(c.actorId)&&hex(c.sessionHash);
const scopeValid=(s:LeaseCalendarScope)=>!!s&&id(s.organizationId)&&id(s.authorityEpoch)&&id(s.snapshotRevision);
const eq=(a:string,b:string)=>hex(a)&&hex(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
async function bounded(q:Queryable){
  await q.query('set transaction isolation level repeatable read read only');
  await q.query("set local statement_timeout = '3000ms'");
  await q.query("set local lock_timeout = '1000ms'");
}
/** Separate calendar proof, never a preference/edit grant. The opaque binding
 * is not a bearer credential: every read still reauthenticates and authorizes
 * exact canonical scope including the published snapshot revision. */
export function createFleetLeaseCalendarCapability(db:Db,authority:LeaseCalendarAuthority,o:LeaseCalendarCapabilityOptions){
  if(db.driver!=='pg'||typeof authority?.read!=='function'||typeof authority?.stillCurrent!=='function'||
    !Buffer.isBuffer(o?.key)||o.key.length!==32||!id(o.deploymentId)||!time(o.ttlMs)||o.ttlMs<1000||o.ttlMs>30000||
    typeof o.now!=='function'||typeof o.allow!=='function')throw Error('lease calendar capability configuration');
  const key=Buffer.from(o.key),deployment=o.deploymentId,ttl=o.ttlMs,clock=o.now,allow=o.allow;
  function gate(){try{return allow()===true;}catch{return false;}}
  const digest=(domain:string,parts:string[])=>createHmac('sha256',key).update(JSON.stringify([domain,deployment,...parts])).digest('hex');
  const sessionDigest=(c:LeaseCalendarSession)=>digest('calendar-session-v1',[c.actorId,c.sessionHash]);
  function derive(c:LeaseCalendarSession,s:LeaseCalendarScope){
    return {sessionEpoch:sessionDigest(c),
      scopeEpoch:digest('calendar-scope-v1',[c.actorId,c.sessionHash,s.organizationId,s.authorityEpoch,s.snapshotRevision])};
  }
  return {
    async read(caller:LeaseCalendarSession):Promise<LeaseCalendarCapability|null>{
      try{
        if(!valid(caller)||!gate())return null;
        const c=Object.freeze({...caller}),start=clock();if(!time(start))return null;
        const first=await db.tx(async q=>{
          await bounded(q);const today=await liveLeaseCalendarOwner(q,c);
          if(!today||!gate())return null;
          const e=await authority.read(q,c);
          if(!e||e.coverage!=='complete'||!scopeValid(e.scope)||!gate())return null;
          const scope=Object.freeze({...e.scope});
          return await authority.stillCurrent(q,c,scope)===true&&gate()?{scope,today}:null;
        });
        if(!first||!gate())return null;
        const current=await db.tx(async q=>{
          await bounded(q);
          return await liveLeaseCalendarOwner(q,c)===first.today&&gate()&&
            await authority.stillCurrent(q,c,first.scope)===true&&
            await liveLeaseCalendarOwner(q,c)===first.today&&gate();
        });
        const end=clock();
        if(!current||!gate()||!time(end)||end<start||end-start>=ttl)return null;
        return {capability:'fleet_lease_calendar_owner',actorId:c.actorId,...derive(c,first.scope),
          today:first.today,validForMs:ttl-(end-start)};
      }catch{return null;}
    },
    bind(caller:LeaseCalendarSession,raw:unknown):LeaseCalendarAuthority|null{
      if(!valid(caller)||!gate()||typeof raw!=='string'||! /^[0-9a-f]{64}\.[0-9a-f]{64}$/.test(raw))return null;
      const c=Object.freeze({...caller}),[session,scope]=raw.split('.');
      if(!eq(sessionDigest(c),session))return null;
      function matches(s:LeaseCalendarScope){
        if(!gate()||!scopeValid(s))return false;
        const d=derive(c,s);return eq(d.sessionEpoch,session)&&eq(d.scopeEpoch,scope);
      }
      function same(who:LeaseCalendarSession){return who.actorId===c.actorId&&who.sessionHash===c.sessionHash;}
      return {
        async read(q,who){if(!same(who)||!gate())return null;
          const e=await authority.read(q,c);return e&&matches(e.scope)?e:null;},
        async stillCurrent(q,who,s){return same(who)&&matches(s)&&await authority.stillCurrent(q,c,s)===true&&matches(s);}
      };
    }
  };
}
