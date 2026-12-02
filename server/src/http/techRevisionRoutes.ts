import type { Db } from '../db/index.ts';
import { techBaseAudience, type TechAudience } from '../domain/techbase.ts';
import { TechRevisionReadGate } from '../services/techRevisionReadGate.ts';
import { TechRevisionLiveAuthority, type TechCanonicalPolicy } from '../services/techRevisionAuthority.ts';
import { TechRevisionStore, parseTechRevisionCommand, type TechRevisionActor } from '../services/techRevisionStore.ts';
import { sha256 } from '../util.ts';
import { bad, forbidden, notFound, HttpError, type Router, type Ctx } from './router.ts';

type Operation='catalog'|'detail'|'command';
export interface TechRevisionHttpBudget {
  /** Durable shared global and actor budget; no bearer or unverified target stored. */
  consume(userId:string,operation:Operation):Promise<boolean>;
}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const documentId=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;
export function techRevisionActor(c:Ctx):TechRevisionActor {
  const token=c.req.headers.authorization;
  if(!c.user||c.user.status!=='active'||!uuid.test(c.user.id)||typeof token!=='string'||
    !/^Bearer [A-Za-z0-9_-]{43}$/.test(token))throw forbidden();
  return {userId:c.user.id,sessionId:sha256(token.slice(7))};
}
export function parseTechCatalogAudience(query:URLSearchParams):TechAudience|undefined {
  const entries=[...query.entries()];
  if(entries.length===0)return undefined;
  if(entries.length!==1||entries[0]![0]!=='audience')throw bad('tech_revision_query');
  const value=entries[0]![1];
  if(value!=='driver'&&value!=='master')throw bad('tech_revision_query');
  return value;
}
function noQuery(c:Ctx){if(c.query.toString()!=='')throw bad('tech_revision_query');}

/** Replacement, never an additional legacy bypass. Deliberately unmounted. */
export function registerTechRevisionRoutes(r:Router,db:Db,options:{
  enabled?:boolean;policy?:TechCanonicalPolicy;budget?:TechRevisionHttpBudget;
}={}){
  if(options.enabled!==true)return;
  if(db.driver!=='pg'||!options.policy||typeof options.budget?.consume!=='function')
    throw Error('TechBase revision HTTP dependencies unavailable');
  if(r.match('GET','/api/techbase')||r.match('GET','/api/techbase/documents/scania-driver')||
    r.match('POST','/api/techbase/revisions/command'))throw Error('TechBase replacement route already registered');
  const authority=new TechRevisionLiveAuthority(options.policy);
  const gate=new TechRevisionReadGate(db,authority);
  const store=new TechRevisionStore(db,authority);
  const budget=options.budget;
  async function live(a:TechRevisionActor){
    const roles=await db.tx(q=>authority.roles(q,a));
    if(!roles)throw forbidden();
    return techBaseAudience(roles);
  }
  async function begin(c:Ctx,op:Operation){
    const a=techRevisionActor(c);
    await live(a);
    if(await budget.consume(a.userId,op)!==true)throw new HttpError(429,'tech_revision_budget');
    return a;
  }
  r.get('/api/techbase',true,async(c:Ctx)=>{
    const requested=parseTechCatalogAudience(c.query);
    const a=await begin(c,'catalog');
    const result=await gate.list(a,requested);
    if(!result)throw forbidden();
    const allowed=await live(a);
    if(requested&&!allowed.includes(requested))throw forbidden();
    return {audiences:result.audiences.filter(v=>allowed.includes(v)),
      documents:result.documents.filter(d=>allowed.includes(d.audience))};
  });
  r.get('/api/techbase/documents/:id',true,async(c:Ctx)=>{
    noQuery(c);
    if(!documentId.test(c.params.id??''))throw notFound();
    const a=await begin(c,'detail');
    const result=await gate.read(a,c.params.id!);
    if(!result)throw notFound();
    const allowed=await live(a);
    if(!allowed.includes(result.document.audience))throw notFound();
    return result;
  });
  r.post('/api/techbase/revisions/command',true,async(c:Ctx)=>{
    noQuery(c);
    if(typeof c.rawBody!=='string'||Buffer.byteLength(c.rawBody)>16_384)
      throw bad('tech_revision_command_size');
    const a=await begin(c,'command');
    const cmd=parseTechRevisionCommand(c.body);
    const ack=await store.append(a,cmd);
    await live(a);
    if(ack.eventId!==cmd.eventId||ack.sequence!==cmd.expectedSequence+1)
      throw Error('invalid TechBase acknowledgement');
    return ack;
  });
}
