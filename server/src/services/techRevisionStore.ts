import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { TECHBASE_CATALOG } from '../domain/techbase.ts';
import { projectTechRevisions, type TechRevisionEvent } from '../domain/techRevisionAudit.ts';
import { bad, conflict, forbidden } from '../http/router.ts';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/);
const bounded = (n:number) => z.string().min(1).max(n).refine(v => v.trim()===v && !/[\u0000-\u001f\u007f]/u.test(v));
const severity = z.enum(['editorial','technical','safety_critical']);
const fields = { documentId:id,eventId:id,revisionId:id,expectedSequence:z.number().int().min(0).max(9999) };
const commandSchema = z.discriminatedUnion('kind',[
  z.object({...fields,kind:z.literal('submit'),predecessorId:id.nullable(),
    change:z.enum(['initial','correction','replacement','restoration']),sourceRef:id,
    sourceEdition:bounded(160),sourceReviewedOn:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    metadataDigest:z.string().regex(/^[a-f0-9]{64}$/),
    rightsMode:z.enum(['link_only','licensed_excerpt','licensed_document']),
    rightsEvidenceRef:id,severity,summary:bounded(500)}).strict(),
  z.object({...fields,kind:z.literal('review'),decision:z.enum(['approve','reject']),
    reviewType:z.enum(['technical','rights']),evidenceRef:id}).strict(),
  z.object({...fields,kind:z.literal('publish')}).strict(),
  z.object({...fields,kind:z.literal('withdraw'),severity,summary:bounded(500),evidenceRef:id}).strict(),
]);
export type TechRevisionCommand = z.infer<typeof commandSchema>;
export interface TechRevisionActor { userId:string; sessionId:string }
type Stored = { sequence:number; event:TechRevisionEvent; command:TechRevisionCommand };
export interface TechRevisionAuthority {
  /** Must bind the authenticated session to actor, current document ACL, actual
   * source/metadata digest and rights/review evidence under compatible locks.
   * For publish revalidate both approvals, actual material and current rights.
   * For replay still require current access, not historical authority.
   * No delivery or irreversible external effect inside retriable Db.tx. */
  authorize(q:Queryable,input:{ actor:TechRevisionActor;command:TechRevisionCommand;
    mode:'append'|'replay';history:readonly TechRevisionEvent[];atMs:number }):Promise<boolean>;
}
export function parseTechRevisionCommand(raw:unknown):TechRevisionCommand {
  const r=commandSchema.safeParse(raw);
  if(!r.success) throw bad('tech_revision_invalid_command');
  return r.data;
}
function eventFor(c:TechRevisionCommand,actorId:string,atMs:number):TechRevisionEvent {
  const {expectedSequence,...fields}=c;
  return {...fields,actorId,atMs,sequence:expectedSequence+1};
}
function ordered(value:unknown):unknown {
  if(Array.isArray(value)) return value.map(ordered);
  if(value!==null && typeof value==='object') return Object.fromEntries(
    Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>[k,ordered(v)]));
  return value;
}
const key=(value:unknown)=>JSON.stringify(ordered(value));
const MAX_BYTES=4_000_000;
const MAX_EVENTS=10_000;

/** Caller holds the transaction-scoped document lock. Shared by writes and gated reads. */
export async function readTechRevisionHistory(q:Queryable,documentId:string) {
  const scope=[documentId];
  const stats=await q.one<{n:string;bytes:string}>(`select count(*)::text n,
    coalesce(sum(octet_length(event::text)+octet_length(command::text)),0)::text bytes
    from tech_revision_events where document_id=$1`,scope);
  const n=Number(stats?.n),bytes=Number(stats?.bytes);
  if(!Number.isSafeInteger(n)||n<0||n>MAX_EVENTS||!Number.isSafeInteger(bytes)||bytes<0||bytes>MAX_BYTES)
    throw conflict('tech_revision_stream_limit');
  const rows=await q.query<Stored>(`select sequence,event,command from tech_revision_events
    where document_id=$1 order by sequence limit 10001`,scope);
  if(rows.length!==n||rows.some((r,i)=>{
    const parsed=commandSchema.safeParse(r.command);
    return !parsed.success||r.sequence!==i+1||parsed.data.documentId!==documentId||
      parsed.data.expectedSequence!==i||!r.event||
      key(r.event)!==key(eventFor(parsed.data,r.event.actorId,r.event.atMs));
  })) throw new Error('invalid revision storage');
  const history=rows.map(r=>r.event);
  if(!projectTechRevisions(documentId,history).ok) throw new Error('invalid revision history');
  return {rows,history,n,bytes};
}

export class TechRevisionStore {
  constructor(private db:Db,private authority:TechRevisionAuthority) {
    if(db.driver!=='pg'||typeof authority?.authorize!=='function')
      throw new Error('TechRevisionStore requires PostgreSQL and canonical authority');
  }
  async append(actor:TechRevisionActor,raw:unknown) {
    const command=parseTechRevisionCommand(raw);
    if(!id.safeParse(actor?.userId).success||typeof actor?.sessionId!=='string'||
      !actor.sessionId||actor.sessionId.length>256) throw forbidden();
    if(!TECHBASE_CATALOG.some(d=>d.id===command.documentId)) throw forbidden();
    return this.db.tx(async q=>{
      const scope=[command.documentId];
      await q.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['tech-revision:'+command.documentId]);
      const clock=await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::bigint::text as ms');
      const atMs=Number(clock?.ms);
      if(!Number.isSafeInteger(atMs)||atMs<0||atMs>8_640_000_000_000_000) throw new Error('invalid database clock');
      // Gate before probing stored IDs; authority must not infer permissions from the command.
      if(await this.authority.authorize(q,{actor,command,mode:'replay',history:[],atMs})!==true) throw forbidden();
      const {rows,history,n,bytes}=await readTechRevisionHistory(q,command.documentId);
      const prior=rows.find(r=>r.event.eventId===command.eventId);
      if(prior) {
        if(await this.authority.authorize(q,{actor,command,mode:'replay',history,atMs})!==true) throw forbidden();
        if(prior.event.actorId!==actor.userId||key(prior.command)!==key(command))
          throw conflict('tech_revision_retry_mismatch');
        return {eventId:command.eventId,sequence:prior.sequence,replayed:true};
      }
      if(await this.authority.authorize(q,{actor,command,mode:'append',history,atMs})!==true) throw forbidden();
      if(n!==command.expectedSequence) throw conflict('tech_revision_sequence_changed');
      const event=eventFor(command,actor.userId,atMs);
      if(n>=MAX_EVENTS||bytes+2*Buffer.byteLength(JSON.stringify([event,command]))+1024>MAX_BYTES)
        throw conflict('tech_revision_stream_limit');
      if(!projectTechRevisions(command.documentId,[...history,event]).ok) throw conflict('tech_revision_transition');
      await q.query(`insert into tech_revision_events(document_id,sequence,event_id,event,command)
        values($1,$2,$3,$4::jsonb,$5::jsonb)`,
        [command.documentId,event.sequence,event.eventId,JSON.stringify(event),JSON.stringify(command)]);
      return {eventId:event.eventId,sequence:event.sequence,replayed:false};
    });
  }
}
