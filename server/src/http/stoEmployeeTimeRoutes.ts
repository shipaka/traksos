import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { sha256 } from '../util.ts';
import { bad, forbidden, HttpError, type Router, type Ctx } from './router.ts';
import { StoEmployeeTimeGrantLifecycle, parseGrantCommand, type StoGrantTargetAuthority } from '../services/stoEmployeeTimeGrantLifecycle.ts';
import { StoEmployeeWorkTimeStore, parseStoTimeCommand, type StoTimeActor } from '../services/stoEmployeeWorkTimeStore.ts';
import { StoEmployeeWorkTimeAuthority } from '../services/stoEmployeeWorkTimeAuthority.ts';
import { readStoTimeProposals, type ProposalScope } from '../services/stoEmployeeTimeProposalRead.ts';

import { StoEmployeeTimeBookingRead, parseStoBookingTimeScope, type StoTimeCorrectionEvidencePolicy, type StoTimeCorrectionHistoryPolicy } from '../services/stoEmployeeTimeBookingRead.ts';
import { StoEmployeeTimeBookingReadAuthority, type StoBookingTimeDisclosurePolicy } from '../services/stoEmployeeTimeBookingReadAuthority.ts';

import {StoEmployeeTimeCommandReceipt,parseStoTimeReceiptLookup,type StoTimeReceiptPolicy} from '../services/stoEmployeeTimeCommandReceipt.ts';

type Operation='proposal-read'|'proposal-write'|'time-write'|'time-read'|'correction-read'|'correction-history-read'|'receipt-read';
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
export function parseStoBookingTimeQuery(query:URLSearchParams) {
  const values:Record<string,string>={};
  const keys=new Set<string>();
  query.forEach((value,key)=>{
    if(!['stationId','employeeId','bookingId'].includes(key)||keys.has(key))
      throw bad('sto_time_read_query');
    keys.add(key);
    values[key]=value;
  });
  if(keys.size!==3)throw bad('sto_time_read_query');
  return parseStoBookingTimeScope(values);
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
  bookingRead?:{enabled?:boolean;policy?:StoBookingTimeDisclosurePolicy};
  correctionEvidence?:{enabled?:boolean;policy?:StoTimeCorrectionEvidencePolicy};
  correctionHistory?:{enabled?:boolean;policy?:StoTimeCorrectionHistoryPolicy};
  commandReceipt?:{enabled?:boolean;policy?:StoTimeReceiptPolicy};
}={}) {
  if(options.enabled!==true)return;
  if(db.driver!=='pg'||typeof options.target?.allowProposal!=='function'||
      typeof options.budget?.consume!=='function')throw Error('STO time HTTP dependencies unavailable');
  const readOptions=options.bookingRead;
  // Validate before registering anything: no half-configured endpoint.
  if(readOptions?.enabled===true&&typeof readOptions.policy?.allow!=='function')
    throw Error('STO booking time read disclosure policy unavailable');
  const bookingRead=readOptions?.enabled===true&&readOptions.policy
    ?new StoEmployeeTimeBookingRead(db,new StoEmployeeTimeBookingReadAuthority(readOptions.policy)):null;
  const correction=options.correctionEvidence;
  if(correction?.enabled===true&&(!bookingRead||typeof correction.policy?.allow!=='function'))
    throw Error('STO correction evidence dependencies unavailable');
  const correctionPolicy=correction?.enabled===true?correction.policy:undefined;
  const history=options.correctionHistory;
  if(history?.enabled===true&&(!bookingRead||typeof history.policy?.allowHistory!=='function'))
    throw Error('STO correction history dependencies unavailable');
  const historyPolicy=history?.enabled===true?history.policy:undefined;
  const receiptOptions=options.commandReceipt;
  if(receiptOptions?.enabled===true&&typeof receiptOptions.policy?.allowReceipt!=='function')
    throw Error('STO time receipt dependencies unavailable');
  const receipt=receiptOptions?.enabled===true&&receiptOptions.policy
    ?new StoEmployeeTimeCommandReceipt(db,new StoEmployeeWorkTimeAuthority(),receiptOptions.policy):null;
  const budget=options.budget;
  const grants=new StoEmployeeTimeGrantLifecycle(db,options.target);
  const time=new StoEmployeeWorkTimeStore(db,new StoEmployeeWorkTimeAuthority());
  async function begin(c:Ctx,op:Operation) {
    const a=stoTimeActor(c);
    await liveSession(db,a);
    if(await budget.consume(a.user.id,op)!==true)throw new HttpError(429,'sto_time_budget');
    return a;
  }
  if(bookingRead)r.get('/api/sto-employee-time/booking-state',true,async(c:Ctx)=>{
    const a=await begin(c,'time-read');
    const scope=parseStoBookingTimeQuery(c.query);
    const result=await bookingRead.read(a,scope);
    await liveSession(db,a);
    if(result.stationId!==scope.stationId||result.employeeId!==scope.employeeId||
        result.bookingId!==scope.bookingId)throw Error('unexpected STO booking scope');
    return result;
  });
  if(bookingRead&&correctionPolicy)r.get('/api/sto-employee-time/correction-evidence',true,async(c:Ctx)=>{
    const a=await begin(c,'correction-read');
    const scope=parseStoBookingTimeQuery(c.query);
    const result=await bookingRead.readCorrectionEvidence(a,scope,correctionPolicy);
    await liveSession(db,a);
    if(result.stationId!==scope.stationId||result.employeeId!==scope.employeeId||
        result.bookingId!==scope.bookingId)throw Error('unexpected STO correction scope');
    return result;
  });
  if(bookingRead&&historyPolicy)r.get('/api/sto-employee-time/correction-history',true,async(c:Ctx)=>{
    const a=await begin(c,'correction-history-read');
    const scope=parseStoBookingTimeQuery(c.query);
    const result=await bookingRead.readCorrectionHistory(a,scope,historyPolicy);
    await liveSession(db,a);
    if(result.stationId!==scope.stationId||result.employeeId!==scope.employeeId||
        result.bookingId!==scope.bookingId)throw Error('unexpected STO correction history scope');
    return result;
  });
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
  if(receipt)r.post('/api/sto-employee-time/events/receipt',true,async(c:Ctx)=>{
    const a=await begin(c,'receipt-read');
    const lookup=parseStoTimeReceiptLookup(commandBody(c));
    const result=await receipt.lookup(a,lookup);
    await liveSession(db,a);
    if(result.requestId!==lookup.requestId)throw Error('unexpected STO receipt identity');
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
