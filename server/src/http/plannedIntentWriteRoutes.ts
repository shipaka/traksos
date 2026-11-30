import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { type Router,type AuthedCtx,forbidden,parse } from './router.ts';
import { sha256 } from '../util.ts';
import { PlannedOrderIntentService } from '../services/plannedOrderIntent.ts';

const requestBody=z.object({
  vehicleId:z.string().uuid(),
  service:z.enum(['electric','diag','air','autonomy','tyre','hydraulics','tow']),
  startsAt:z.string().max(24),endsAt:z.string().max(24),
  requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
}).strict();
const decisionBody=z.object({expectedVersion:z.number().int().min(1).max(2147483646),allow:z.boolean()}).strict();
function actor(c:AuthedCtx){
  const token=/^Bearer ([^\s]+)$/i.exec(c.req.headers.authorization??'')?.[1];
  if(!token||token.length>4096)throw forbidden('Сессия больше не действует');
  return {id:c.user.id,sessionHash:sha256(token)};
}
type IntentAckRow={id:string;version:number;status:string};
function ack(row:IntentAckRow){
  return {id:row.id,version:row.version,status:row.status,orderCreated:false as const,
    bookingConfirmed:false as const,financialConsent:false as const};
}
/** Unmounted candidate. Enable only alongside the scoped read routes and
 * the reviewed client/driver workflow; the normal auth middleware is required.
 * A permission decision never creates an order or launches dispatch.
 */
export function registerPlannedIntentWriteRoutes(r:Router,options:{
  db:Db;enabled:boolean;sandbox:boolean;now?:()=>Date;
}){
  if(options.enabled!==true||options.sandbox!==false||options.db.driver!=='pg')return false;
  const svc=new PlannedOrderIntentService(options.db,options.now??(()=>new Date()));
  r.post('/api/planned-intents',['client','driver'],async(c:AuthedCtx)=>{
    const a=actor(c),b=parse(requestBody,c.body);
    return ack(await svc.request(a,b));
  });
  r.post('/api/planned-intents/:id/owner-decision',['client'],async(c:AuthedCtx)=>{
    const a=actor(c),b=parse(decisionBody,c.body);
    return ack(await svc.decide(a,c.params.id,b.expectedVersion,b.allow));
  });
  return true;
}
