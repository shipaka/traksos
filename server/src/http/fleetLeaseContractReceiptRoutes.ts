import {createHash} from 'node:crypto';
import type {Db} from '../db/index.ts';
import {bad,forbidden,HttpError,type Ctx,type Router} from './router.ts';
import {parseLeaseRevisionIntent} from './fleetLeaseContractRoutes.ts';
import {fleetLeaseRootOwnerPreflight} from '../services/fleetLeaseOrganizationBoundary.ts';
import {readFleetLeaseContractReceipt,type LeaseReceiptPolicy} from '../services/fleetLeaseContractReceipt.ts';
import type {LeaseCalendarSession} from '../services/fleetLeaseCalendar.ts';
export type LeaseReceiptRouteOptions={
  enabled?:boolean;allowProductionRead?:()=>boolean;policy?:LeaseReceiptPolicy;
  budget?:{consume(actorId:string,operation:'lease-contract-receipt'):Promise<boolean>};
};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
function caller(c:Ctx):LeaseCalendarSession{
  const u=c.user,header=c.req.headers.authorization;
  if(!u||!uuid(u.id)||u.status!=='active'||u.owner_id!==null||!Array.isArray(u.roles)||
    u.roles.length!==1||u.roles[0]!=='client'||typeof header!=='string'||
    !/^Bearer [A-Za-z0-9._~+\/=-]{1,512}$/.test(header))throw forbidden();
  return Object.freeze({actorId:u.id,sessionHash:createHash('sha256').update(header.slice(7)).digest('hex')});
}
/** POST lookup keeps private identifiers out of the URL; no mutations, no
 * retry of a prior command. Independent deployment and budget gates. */
export function registerFleetLeaseContractReceiptRoutes(r:Router,db:Db,options:LeaseReceiptRouteOptions={}){
  if(options.enabled!==true)return;
  if(db.driver!=='pg'||typeof options.allowProductionRead!=='function'||
    typeof options.policy?.select!=='function'||typeof options.policy?.allowPublication!=='function'||
    typeof options.policy?.allowReceipt!=='function'||typeof options.budget?.consume!=='function')
    throw Error('Lease contract receipt dependencies unavailable');
  const allow=options.allowProductionRead,policy=options.policy,budget=options.budget;
  r.post('/api/fleet/lease-contracts/receipt',true,async(c:Ctx)=>{
    if(allow()!==true)throw forbidden();
    const identity=caller(c);
    if(c.query.toString()!==''||typeof c.rawBody!=='string'||Buffer.byteLength(c.rawBody,'utf8')>4096)
      throw bad('lease_contract_intent');
    const intent=Object.freeze(parseLeaseRevisionIntent(c.body));
    if(!await fleetLeaseRootOwnerPreflight(db,identity)||allow()!==true)throw forbidden();
    if(await budget.consume(identity.actorId,'lease-contract-receipt')!==true)
      throw new HttpError(429,'lease_contract_receipt_budget','Повторите запрос позже');
    if(allow()!==true)throw forbidden();
    const result=await readFleetLeaseContractReceipt(db,identity,intent,policy);
    if(allow()!==true||!await fleetLeaseRootOwnerPreflight(db,identity)||allow()!==true)
      return {status:'unavailable'};
    return result;
  });
}
