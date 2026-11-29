import {createHmac} from 'node:crypto';
import {z} from 'zod';
import type {Db} from '../db/index.ts';

const opaqueId=z.string().uuid();
const observation=z.object({
  eventId:opaqueId,
  chainId:opaqueId,
  serviceId:z.string().regex(/^[a-z][a-z0-9_]{0,47}$/),
  kind:z.enum(['view','click','search_start','card_open','form_start','call_attempt']),
}).strict();
const batchSchema=z.object({
  sessionId:opaqueId,
  events:z.array(observation).min(1).max(20),
}).strict();
export type Surface='public_home'|'workspace';
export type Platform='desktop_web'|'mobile_web'|'android';

/** Must be constructed by the server adapter, never deserialized from the
 * event body. Production opt-in/role/bot checks are not implemented here. */
export interface ObservationContext {
  measurementAllowed:boolean;
  excludedTraffic:boolean;
  surface:Surface;
  platform:Platform;
  allowedServices:ReadonlySet<string>;
}
type IntakeResult={status:'excluded'|'invalid'|'limited'|'stored';inserted:number};

export class AnalyticsIngestion {
  constructor(private db:Db,private secret:Buffer){
    if(secret.length<32) throw new Error('Analytics HMAC secret must be at least 32 bytes');
    this.secret=Buffer.from(secret);
  }
  private key(namespace:string,...parts:string[]){
    return createHmac('sha256',this.secret).update(JSON.stringify([namespace,...parts])).digest('hex');
  }
  /** Only low-trust observations. Never accepts order outcomes, provider
   * availability, contact details, timestamps or arbitrary metadata. */
  async record(body:unknown,ctx:ObservationContext):Promise<IntakeResult>{
    if(!ctx.measurementAllowed||ctx.excludedTraffic) return {status:'excluded',inserted:0};
    const parsed=batchSchema.safeParse(body);
    if(!parsed.success) return {status:'invalid',inserted:0};
    const {sessionId,events}=parsed.data;
    if(events.some(e=>!ctx.allowedServices.has(e.serviceId)) ||
       new Set(events.map(e=>e.eventId.toLowerCase())).size!==events.length)
      return {status:'invalid',inserted:0};
    const session=this.key('session',sessionId.toLowerCase());
    // PostgreSQL transaction lock serializes the rolling quota across instances.
    // Caller must additionally enforce request body size and global abuse limits.
    return this.db.tx(async q=>{
      await q.query('select pg_advisory_xact_lock(hashtext($1))',[session]);
      const count=await q.one<{n:number}>(`select count(*)::int as n from analytics_observations
        where session_key=$1 and received_at>=now()-interval '1 minute'`,[session]);
      if(!count || count.n+events.length>120) return {status:'limited',inserted:0};
      let inserted=0;
      for(const e of events){
        const chain=this.key('chain',session,e.serviceId,e.chainId.toLowerCase());
        const event=this.key('event',session,e.eventId.toLowerCase());
        const rows=await q.query(`insert into analytics_observations
          (event_key,session_key,chain_key,service_id,event_kind,surface,platform)
          values ($1,$2,$3,$4,$5,$6,$7) on conflict (event_key) do nothing returning event_key`,
          [event,session,chain,e.serviceId,e.kind,ctx.surface,ctx.platform]);
        inserted+=rows.length;
      }
      return {status:'stored',inserted};
    });
  }
  /** Explicit opt-out cleanup of observations linked to the supplied session.
   * The future adapter must prove ownership of the opaque session token. */
  async eraseSession(sessionId:string):Promise<void>{
    const id=opaqueId.parse(sessionId).toLowerCase();
    const session=this.key('session',id);
    await this.db.tx(async q=>{
      await q.query('select pg_advisory_xact_lock(hashtext($1))',[session]);
      await q.query('delete from analytics_observations where session_key=$1',[session]);
    });
  }
  /** Proposed raw retention from #324; wire to server housekeeping only
   * after policy approval. No automatic production collection yet. */
  async purgeExpired():Promise<void>{
    await this.db.query("delete from analytics_observations where received_at < now()-interval '90 days'");
  }
}
