import {createHash,randomUUID} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import type {LeaseCalendarSession} from './fleetLeaseCalendar.ts';
import type {LeaseAppendCommand} from './fleetLeaseContractAppend.ts';
import type {LeaseContractIntentResolver,LeaseRevisionIntent} from '../http/fleetLeaseContractRoutes.ts';
import {fleetLeaseRootOwnerPreflight} from './fleetLeaseOrganizationBoundary.ts';
import {leaseContractRevisionDigest} from './fleetLeaseContractSnapshot.ts';

type Approval={approvalId:string;command:LeaseAppendCommand};
type IntentRow={intent_id:string;request_id:string;actor_id:string;session_binding:string;
  approval_id:string;expected_revision:number;row_digest:string;live:boolean};
export interface LeaseIntentPolicy {
  // Trusted independent server approval, not a client-supplied command.
  // Issue must acquire compatible canonical locks and verify current exact
  // legal party, lifecycle, evidence, session, organization and vehicle epochs.
  approveIssue(q:Queryable,c:LeaseCalendarSession,approvalId:string,requestId:string):Promise<Approval|null>;
  // Reconstruct ONLY the original immutable approved command, never latest.
  // Independently check current exact authorization, revocation and expiry.
  // locked=true means F already holds canonical locks; no reversed lock order.
  resolveApproval(q:Queryable,c:LeaseCalendarSession,approvalId:string,requestId:string,
    locked:boolean):Promise<Approval|null>;
}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const revision=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<2147483647;
const validCaller=(c:LeaseCalendarSession)=>!!c&&uuid(c.actorId)&&hash(c.sessionHash);
const sessionBinding=(c:LeaseCalendarSession)=>createHash('sha256').update(JSON.stringify(['lease-intent-session-v1',c.actorId,c.sessionHash])).digest('hex');
const validIntent=(i:LeaseRevisionIntent)=>!!i&&uuid(i.intentId)&&uuid(i.requestId)&&revision(i.expectedRevision);
function canonical(a:Approval|null,approvalId:string,requestId:string):LeaseAppendCommand|null{
  const c=a?.command;
  if(!a||a.approvalId!==approvalId||!c||c.requestId!==requestId||!revision(c.expectedRevision)||
    !c.row||c.row.revision!==c.expectedRevision+1||!uuid(c.row.organizationId)||!uuid(c.row.vehicleId))return null;
  return Object.freeze({requestId:c.requestId,expectedRevision:c.expectedRevision,row:Object.freeze({...c.row})});
}
const columns="intent_id::text,request_id::text,actor_id::text,session_binding,approval_id,expected_revision,row_digest,(expires_at>clock_timestamp()) as live";
async function read(q:Queryable,c:LeaseCalendarSession,requestId:string):Promise<IntentRow|null>{
  const rows=await q.query<IntentRow>("select "+columns+" from fleet_lease_contract_intents "+
    "where actor_id=$1::uuid and request_id=$2::uuid limit 2",[c.actorId,requestId]);
  if(!Array.isArray(rows)||rows.length>1)throw Error('lease intent unavailable');
  return rows[0]??null;
}
function matches(r:IntentRow,c:LeaseCalendarSession,cmd:LeaseAppendCommand,approvalId:string):boolean{
  return !!r&&r.live===true&&uuid(r.intent_id)&&r.actor_id===c.actorId&&r.request_id===cmd.requestId&&
    r.session_binding===sessionBinding(c)&&r.approval_id===approvalId&&
    r.expected_revision===cmd.expectedRevision&&r.row_digest===leaseContractRevisionDigest(cmd.row);
}
function reject():never{throw Error('lease intent unavailable');}
/** Internal issuer only. No HTTP, no approval creation. Request UUID cannot be
 * rebound even after expiry; an uncertain result never authorizes a new ID.
 */
export async function issueFleetLeaseIntent(db:Db,c:LeaseCalendarSession,requestId:string,
  approvalId:string,policy:LeaseIntentPolicy):Promise<LeaseRevisionIntent|null>{
  if(db.driver!=='pg'||!validCaller(c)||!uuid(requestId)||!id(approvalId))return null;
  const caller=Object.freeze({...c});
  try{return await db.tx(async q=>{
    await q.query("set local statement_timeout = '3000ms'");
    await q.query("set local lock_timeout = '1000ms'");
    if(!await fleetLeaseRootOwnerPreflight(q,caller))reject();
    const cmd=canonical(await policy.approveIssue(q,caller,approvalId,requestId),approvalId,requestId);
    if(!cmd)reject();
    let existing=await read(q,caller,requestId);
    if(!existing){
      const rows=await q.query<IntentRow>(
        "insert into fleet_lease_contract_intents (intent_id,actor_id,request_id,session_binding,approval_id,expected_revision,row_digest,issued_at,expires_at) "+
        "select $1::uuid,$2::uuid,$3::uuid,$4,$5,$6,$7,t.at,t.at+interval '15 minutes' from (select clock_timestamp() as at) t "+
        "on conflict do nothing returning "+columns,
        [randomUUID(),caller.actorId,requestId,sessionBinding(caller),approvalId,cmd.expectedRevision,leaseContractRevisionDigest(cmd.row)]);
      if(!Array.isArray(rows)||rows.length>1)reject();
      existing=rows[0]??await read(q,caller,requestId);
    }
    if(!existing||!matches(existing,caller,cmd,approvalId))reject();
    const confirmed=canonical(await policy.resolveApproval(q,caller,approvalId,requestId,true),approvalId,requestId);
    if(!confirmed||!matches(existing,caller,confirmed,approvalId)||
      !await fleetLeaseRootOwnerPreflight(q,caller))reject();
    const fresh=await read(q,caller,requestId);
    if(!fresh||fresh.intent_id!==existing.intent_id||!matches(fresh,caller,cmd,approvalId))reject();
    return {intentId:existing.intent_id,requestId,expectedRevision:cmd.expectedRevision};
  });}catch{return null;}
}
async function resolve(q:Queryable,c:LeaseCalendarSession,i:LeaseRevisionIntent,policy:LeaseIntentPolicy,
  locked:boolean,expected?:Readonly<LeaseAppendCommand>):Promise<LeaseAppendCommand|null>{
  if(!validCaller(c)||!validIntent(i)||!await fleetLeaseRootOwnerPreflight(q,c))return null;
  const stored=await read(q,c,i.requestId);
  if(!stored||stored.live!==true||stored.intent_id!==i.intentId||stored.actor_id!==c.actorId||
    stored.request_id!==i.requestId||stored.session_binding!==sessionBinding(c)||
    stored.expected_revision!==i.expectedRevision||!id(stored.approval_id))return null;
  const cmd=canonical(await policy.resolveApproval(q,c,stored.approval_id,i.requestId,locked),stored.approval_id,i.requestId);
  if(!cmd||!matches(stored,c,cmd,stored.approval_id))return null;
  if(expected&&(expected.requestId!==cmd.requestId||expected.expectedRevision!==cmd.expectedRevision||
    leaseContractRevisionDigest(expected.row)!==stored.row_digest))return null;
  const fresh=await read(q,c,i.requestId);
  if(!fresh||fresh.intent_id!==stored.intent_id||!matches(fresh,c,cmd,stored.approval_id)||
    !await fleetLeaseRootOwnerPreflight(q,c))return null;
  return cmd;
}
/** H adapter; locked check MUST be used inside C's transaction after F locks.
 * Fresh read checks are not legal authority and never replace the locked gate.
 */
export function createFleetLeaseIntentResolver(db:Db,policy:LeaseIntentPolicy):LeaseContractIntentResolver{
  async function fresh(c:LeaseCalendarSession,i:LeaseRevisionIntent,expected?:Readonly<LeaseAppendCommand>){
    if(db.driver!=='pg')return null;
    try{return await db.tx(async q=>{
      await q.query("set transaction isolation level repeatable read read only");
      await q.query("set local statement_timeout = '3000ms'");
      return resolve(q,c,i,policy,false,expected);
    });}catch{return null;}
  }
  return {
    resolve:(c,i)=>fresh(c,i),
    async stillAllowed(c,i,cmd){return !!await fresh(c,i,cmd);},
    async stillAllowedLocked(q,c,i,cmd){return db.driver==='pg'&&!!await resolve(q,c,i,policy,true,cmd);}
  };
}
