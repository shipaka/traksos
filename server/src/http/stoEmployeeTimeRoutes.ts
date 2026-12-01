import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { sha256 } from '../util.ts';
import { bad, forbidden, HttpError, type Router, type Ctx } from './router.ts';
import { StoEmployeeTimeGrantLifecycle, parseGrantCommand, type StoGrantTargetAuthority } from '../services/stoEmployeeTimeGrantLifecycle.ts';
import { StoEmployeeWorkTimeStore, parseStoTimeCommand, type StoTimeActor } from '../services/stoEmployeeWorkTimeStore.ts';
import { StoEmployeeWorkTimeAuthority } from '../services/stoEmployeeWorkTimeAuthority.ts';
import { readStoTimeProposals, type ProposalScope } from '../services/stoEmployeeTimeProposalRead.ts';

type Operation='proposal-read'|'proposal-write'|'time-write';
/** Mandatory shared durable actor/global/target budget. Do not retain tokens,
 * request bodies or arbitrary unverified target identifiers as metrics. */
export interface StoTimeHttpBudget {
  consume(actorId:string,operation:Operation):Promise<boolean>;
}
const uuid=z.string().uuid().refine(v=>v===v.toLowerCase());
export function stoTimeActor(c:Ctx):StoTimeActor {
  const header=c.req.headers.authorization;
  if(!c.user || c.user.status!=='active' || !uuid.safeParse(c.user.id).success ||
    typeof header!=='string' || !/^Bearer [A-Za-z0-9._~+\/=-]{1,512}$/.test(header))
    throw forbidden();
  return {user:c.user,sessionId:sha256(header.slice(7))};
}
export function parseStoProposalScope(query:URLSearchParams):ProposalScope {
  const keys=new Set<string>();
  query.forEach((_v,key)=>{
    if(!['side','stationId'].includes(key)||keys.has(key))throw bad('sto_time_query');
    keys.add(key);
  });
  const side=query.get('side');
  if(side==='recipient'&&!keys.has('stationId'))return {side};
  const stationId=uuid.safeParse(query.get('stationId'));
  if(side==='owner'&&stationId.success)return {side,stationId:stationId.data};
  throw bad('sto_time_query');
}
function commandBody(c:Ctx) {
  if(c.query.toString()!=='' || typeof c.rawBody!=='string' ||
      Buffer.byteLength(c.rawBody)>32_768)throw bad('sto_time_command_size_or_query');
  return c.body;
}
async function liveSession(db:Db,a:StoTimeActor) {
  const row=await db.one<{ok:boolean}>(`select exists(select 1 from sessions s join users u on u.id=s.user_id
    where s.token_hash=$1 and s.user_id=$2 and s.expires_at>clock_timestamp()
    and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
    and u.admin_preview_until is null) as ok`,[a.sessionId,a.user.id]);
  if(row?.ok!==true)throw forbidden();
}
/** Deliberately not mounted. Activation requires reviewed schemas, durable budget,
 * verified target provider, shared lock order, ingress limits and CI. */
export function registerStoEmployeeTimeRoutes(r:Router,db:Db,options:{
  enabled?:boolean;target?:StoGrantTargetAuthority;budget?:StoTimeHttpBudget;
}={}) {
  if(options.enabled!==true)return;
  if(db.driver!=='pg'||typeof options.target?.allowProposal!=='function'||
      typeof options.budget?.consume!=='function')throw Error('STO time HTTP dependencies unavailable');
  const budget=options.budget;
  const grants=new StoEmployeeTimeGrantLifecycle(db,options.target);
  const time=new StoEmployeeWorkTimeStore(db,new StoEmployeeWorkTimeAuthority());
  async function begin(c:Ctx,op:Operation) {
    const a=stoTimeActor(c);
    await liveSession(db,a);
    if(await budget.consume(a.user.id,op)!==true)throw new HttpError(429,'sto_time_budget');
    return a;
  }
  r.get('/api/sto-employee-time/proposals',true,async(c:Ctx)=>{
    const a=await begin(c,'proposal-read');
    const scope=parseStoProposalScope(c.query);
    const result=await readStoTimeProposals(db,a,scope);
    await liveSession(db,a);
    return result;
  });
  r.post('/api/sto-employee-time/proposals/command',true,async(c:Ctx)=>{
    const a=await begin(c,'proposal-write');
    const cmd=parseGrantCommand(commandBody(c));
    const result=await grants.execute(a,cmd);
    await liveSession(db,a);
    if(result.proposalId!==cmd.proposalId)throw Error('unexpected STO grant acknowledgement');
    return result;
  });
  r.post('/api/sto-employee-time/events/command',true,async(c:Ctx)=>{
    const a=await begin(c,'time-write');
    const cmd=parseStoTimeCommand(commandBody(c));
    const result=await time.append(a,cmd);
    await liveSession(db,a);
    if(result.requestId!==cmd.requestId||result.revision!==cmd.expectedRevision+1)
      throw Error('unexpected STO time acknowledgement');
    return result;
  });
}
