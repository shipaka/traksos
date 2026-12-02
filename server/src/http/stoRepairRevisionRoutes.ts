import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { StoRepairRevisions } from '../services/stoRepairRevisions.ts';
import { bad, forbidden, parse, type AuthedCtx, type Router } from './router.ts';

const base='/api/sto-repair-revisions/:bookingId';
const station=['service'], customer=['client'];
const bookingId=z.string().uuid();
const version=z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const expectedVersion=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER-1);
const money=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const amounts=z.object({work:money,parts:money,workDiscount:money,partsDiscount:money}).strict();
const submission=z.object({expectedVersion,amounts,requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),reason:z.string().trim().max(500).optional()}).strict();
const decision=z.object({version,decision:z.enum(['accepted','rejected'])}).strict();
const exactVersion=z.object({version}).strict();
const exactWork=z.object({version,generation:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)}).strict();

function actor(c:AuthedCtx,role:string){
  if(!c.user || c.user.status!=='active' || !c.user.roles.includes(role))throw forbidden();
  return c.user;
}
function noQuery(c:AuthedCtx){
  if(c.query.size!==0)throw bad('sto_revision_invalid_query');
}
function cursor(q:URLSearchParams){
  if(q.size===0)return undefined;
  if(q.size!==1 || !q.has('beforeVersion'))throw bad('sto_revision_invalid_query');
  const raw=q.get('beforeVersion')!;
  if(!/^[1-9][0-9]{0,15}$/.test(raw))throw bad('sto_revision_invalid_query');
  return parse(version,Number(raw));
}
function id(c:AuthedCtx){return parse(bookingId,c.params.bookingId);}

/** Opt-in only; registration and rollout require separate integration.
 * All actor/booking permissions are rechecked in the transactional service.
 * No invoice creation, transfer, or payment is exposed here. */
export function registerStoRepairRevisionRoutes(router:Router,db:Db){
  const revisions=new StoRepairRevisions(db);
  router.get(base+'/station/current',station,(c:AuthedCtx)=>{
    const a=actor(c,'service');noQuery(c);return revisions.current(a,id(c),'station');
  });
  router.get(base+'/customer/current',customer,(c:AuthedCtx)=>{
    const a=actor(c,'client');noQuery(c);return revisions.current(a,id(c),'customer');
  });
  router.get(base+'/station/history',station,(c:AuthedCtx)=>
    revisions.history(actor(c,'service'),id(c),'station',cursor(c.query)));
  router.get(base+'/customer/history',customer,(c:AuthedCtx)=>
    revisions.history(actor(c,'client'),id(c),'customer',cursor(c.query)));
  router.post(base+'/station/submit',station,(c:AuthedCtx)=>{
    const a=actor(c,'service');noQuery(c);const b=parse(submission,c.body);
    return revisions.submit(a,id(c),b.expectedVersion,b.amounts,b.requestKey,b.reason);
  });
  router.post(base+'/customer/decide',customer,(c:AuthedCtx)=>{
    const a=actor(c,'client');noQuery(c);const b=parse(decision,c.body);
    return revisions.decide(a,id(c),b.version,b.decision);
  });
  router.post(base+'/station/withdraw',station,(c:AuthedCtx)=>{
    const a=actor(c,'service');noQuery(c);const b=parse(exactVersion,c.body);
    return revisions.decide(a,id(c),b.version,'withdrawn');
  });
  router.post(base+'/station/report-final',station,(c:AuthedCtx)=>{
    const a=actor(c,'service');noQuery(c);const b=parse(exactWork,c.body);
    return revisions.reportFinal(a,id(c),b.version,b.generation);
  });
  router.post(base+'/customer/approve-final',customer,(c:AuthedCtx)=>{
    const a=actor(c,'client');noQuery(c);const b=parse(exactWork,c.body);
    return revisions.approveFinal(a,id(c),b.version,b.generation);
  });
}
