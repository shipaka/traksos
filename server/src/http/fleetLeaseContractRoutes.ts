import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden,HttpError,type Router,type Ctx} from './router.ts';
import {appendFleetLeaseContract,type LeaseAppendAuthority,type LeaseAppendCommand} from '../services/fleetLeaseContractAppend.ts';
import {fleetLeaseRootOwnerPreflight} from '../services/fleetLeaseOrganizationBoundary.ts';
import {leaseContractRevisionDigest} from '../services/fleetLeaseContractSnapshot.ts';
import type {LeaseCalendarSession} from '../services/fleetLeaseCalendar.ts';

export type LeaseRevisionIntent={requestId:string;intentId:string;expectedRevision:number};
export interface LeaseContractIntentResolver {
  // Resolve a server-issued immutable intent; bind actor, session, exact
  // organization/vehicle epochs, parties, approved evidence and request UUID.
  // Never substitute a newer intent on retry. Durable exact binding and current
  // independent authorization are mandatory; no legal action or external I/O.
  resolve(c:LeaseCalendarSession,intent:Readonly<LeaseRevisionIntent>):Promise<LeaseAppendCommand|null>;
  // Independent fresh disclosure/write-or-receipt gate after resolution and
  // after the transaction, including exact command and current authority.
  // A committed write may exist even when this final check denies disclosure.
  stillAllowed(c:LeaseCalendarSession,intent:Readonly<LeaseRevisionIntent>,
    command:Readonly<LeaseAppendCommand>):Promise<boolean>;
  // Recheck the immutable intent under the canonical F transaction locks.
  stillAllowedLocked(q:Queryable,c:LeaseCalendarSession,intent:Readonly<LeaseRevisionIntent>,
    command:Readonly<LeaseAppendCommand>):Promise<boolean>;
}
export type LeaseContractRouteOptions={
  enabled?:boolean;allowProductionWrite?:()=>boolean;
  resolver?:LeaseContractIntentResolver;authority?:LeaseAppendAuthority;
  budget?:{consume(actorId:string,operation:'lease-contract-append'):Promise<boolean>};
};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
function caller(c:Ctx):LeaseCalendarSession{
  const u=c.user,header=c.req.headers.authorization;
  if(!u||!uuid(u.id)||u.status!=='active'||u.owner_id!==null||!Array.isArray(u.roles)||
    u.roles.length!==1||u.roles[0]!=='client'||typeof header!=='string'||
    !/^Bearer [A-Za-z0-9._~+\/=-]{1,512}$/.test(header))throw forbidden();
  return {actorId:u.id,sessionHash:createHash('sha256').update(header.slice(7)).digest('hex')};
}
export function parseLeaseRevisionIntent(body:unknown):LeaseRevisionIntent{
  if(!body||typeof body!=='object'||Array.isArray(body))throw bad('lease_contract_intent');
  const v=body as Record<string,unknown>,keys=Object.keys(v);
  if(keys.length!==3||!keys.every(k=>['request_id','intent_id','expected_revision'].includes(k))||
    !uuid(v.request_id)||!uuid(v.intent_id)||typeof v.expected_revision!=='number'||
    !Number.isInteger(v.expected_revision)||v.expected_revision<0||v.expected_revision>=2147483647)
    throw bad('lease_contract_intent');
  return {requestId:v.request_id,intentId:v.intent_id,expectedRevision:v.expected_revision};
}
function unavailable():never{
  // Never assert non-commit. Recovery requires same immutable intent/request
  // and a current grant; no automatic retry or new UUID.
  throw new HttpError(503,'lease_contract_unavailable','Результат не подтверждён');
}
/** Default-off unmounted registrar. Calendar remains P12-07's existing GET.
 * The intent issuer, durable resolution/receipt policy, budget and F authority
 * are mandatory independent dependencies, not provided or activated here.
 */
export function registerFleetLeaseContractRoutes(r:Router,db:Db,options:LeaseContractRouteOptions={}){
  if(options.enabled!==true)return;
  if(db.driver!=='pg'||typeof options.allowProductionWrite!=='function'||
    typeof options.resolver?.resolve!=='function'||typeof options.resolver?.stillAllowed!=='function'||
    typeof options.resolver?.stillAllowedLocked!=='function'||
    typeof options.budget?.consume!=='function'||typeof options.authority?.lockAndAuthorize!=='function'||
    typeof options.authority?.verifiedDocuments!=='function'||typeof options.authority?.approveChange!=='function'||
    typeof options.authority?.stillCurrent!=='function'||typeof options.authority?.publish!=='function')
    throw Error('Lease contract HTTP dependencies unavailable');
  const allow=options.allowProductionWrite,resolver=options.resolver,budget=options.budget,authority=options.authority;
  function gate(){if(allow()!==true)throw forbidden();}
  async function live(identity:LeaseCalendarSession){
    if(!await fleetLeaseRootOwnerPreflight(db,identity))throw forbidden();
  }
  r.post('/api/fleet/lease-contracts/revisions',true,async(c:Ctx)=>{
    gate();
    const identity=Object.freeze(caller(c));
    if(c.query.toString()!==''||typeof c.rawBody!=='string'||
      Buffer.byteLength(c.rawBody,'utf8')>4096)throw bad('lease_contract_intent');
    const intent=Object.freeze(parseLeaseRevisionIntent(c.body));
    await live(identity);gate();
    if(await budget.consume(identity.actorId,'lease-contract-append')!==true)
      throw new HttpError(429,'lease_contract_budget','Повторите запрос позже');
    gate();
    const resolved=await resolver.resolve(identity,intent);
    if(!resolved||!resolved.row||resolved.requestId!==intent.requestId||
      resolved.expectedRevision!==intent.expectedRevision||
      resolved.row.revision!==intent.expectedRevision+1)throw forbidden();
    const command=Object.freeze({requestId:resolved.requestId,expectedRevision:resolved.expectedRevision,
      row:Object.freeze({...resolved.row})});
    const digest=leaseContractRevisionDigest(command.row);
    if(await resolver.stillAllowed(identity,intent,command)!==true)throw forbidden();
    await live(identity);gate();
    // Existing C writer performs independent exact proof/authorization and
    // transaction-scoped F lock checks. No request-derived scope or actor.
    const lockedAuthority:LeaseAppendAuthority={
      ...authority,
      async lockAndAuthorize(q,c,cmd){
        const grant=await authority.lockAndAuthorize(q,c,cmd);
        return grant&&await resolver.stillAllowedLocked(q,c,intent,command)===true?grant:null;
      },
      async stillCurrent(q,c,scope){
        return await authority.stillCurrent(q,c,scope)===true&&
          await resolver.stillAllowedLocked(q,c,intent,command)===true;
      },
      // Preserve receiver binding even for class-based injected dependencies.
      verifiedDocuments:(q,c,scope,rows)=>authority.verifiedDocuments(q,c,scope,rows),
      approveChange:(q,c,scope,cmd)=>authority.approveChange(q,c,scope,cmd),
      publish:(q,c,previous,next,digest)=>authority.publish(q,c,previous,next,digest)
    };
    const result=await appendFleetLeaseContract(db,identity,command,lockedAuthority);
    if(result.status==='unavailable')unavailable();
    try{
      gate();await live(identity);
      if(await resolver.stillAllowed(identity,intent,command)!==true||
        leaseContractRevisionDigest(command.row)!==digest)unavailable();
      gate();
    }catch{unavailable();}
    if((result.status!=='saved'&&result.status!=='replayed')||result.revision!==command.row.revision)unavailable();
    return {status:result.status,request_id:intent.requestId,revision:result.revision};
  });
}
