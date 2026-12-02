import type {Db,Queryable} from '../db/index.ts';
import type {ContactDriverHttpPolicy} from '../http/orderContactDriverRoutes.ts';
import {orderContactEventFields,parseOrderContactCommand,type ContactActor,type ContactLifecycleAuthority,type OrderContactEvent} from './orderContactLifecycle.ts';
import {projectCompleteContactHistory} from './orderContactReadGate.ts';
import type {OrderContactDriverView,DriverContactView} from './orderContactDriverView.ts';
type Disclosure=Parameters<ContactDriverHttpPolicy['disclose']>[2];
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const keys=['orderId','scopeEpoch','contactId','viewer','state','assignmentId','revision','expiresAt','canPropose','canAccept','canRevoke'] as const;
function sameView(a:DriverContactView,b:DriverContactView){
  return Object.keys(a).length===keys.length&&Object.keys(b).length===keys.length&&
    keys.every(k=>Object.hasOwn(a,k)&&Object.hasOwn(b,k)&&a[k]===b[k]);
}
async function clock(q:Queryable):Promise<number>{
  const r=await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::bigint::text as ms');
  if(typeof r?.ms!=='string'||!/^(0|[1-9][0-9]{0,15})$/.test(r.ms))throw Error('invalid clock');
  const n=Number(r.ms);if(!Number.isSafeInteger(n)||n>8_640_000_000_000_000)throw Error('invalid clock');
  return n;
}
type Dependencies={view:Pick<OrderContactDriverView,'read'>;lifecycle:ContactLifecycleAuthority;
  verifiedDeployment(q:Queryable):Promise<boolean>};
/** Fresh result disclosure, not write permission or delivery authorization.
 * A receipt proves only the exact recorded event, including a terminal revoke.
 * The view and receipt transactions have independent authorization and locks.
 * No guarantee beyond their commit boundary. */
export function createOrderContactDriverDisclosure(db:Db,d:Dependencies):ContactDriverHttpPolicy['disclose']{
  if(db.driver!=='pg'||typeof d?.view?.read!=='function'||typeof d.lifecycle?.authorize!=='function'||
    typeof d.verifiedDeployment!=='function')throw Error('canonical contact disclosure dependencies required');
  return async(actor:ContactActor,orderId:string,result:Disclosure)=>{
    if(!uuid(actor?.userId)||typeof actor.sessionHash!=='string'||!/^[a-f0-9]{64}$/.test(actor.sessionHash)||
       !uuid(orderId)||!result)return false;
    const a={userId:actor.userId,sessionHash:actor.sessionHash};
    try{
      const payload=structuredClone(result);
      if(payload.kind==='view'){
        if(payload.view.orderId!==orderId)return false;
        // T6 performs a complete freshly authorized read. The composition
        // binds its T4 authority to the independently verified T5 epoch.
        const current=await d.view.read({...a},orderId);
        return !!current&&sameView(current,payload.view);
      }
      if(payload.kind!=='receipt')return false;
      const c=parseOrderContactCommand(payload.command),ack=payload.ack;
      if(c.orderId!==orderId||c.role!=='driver'||!ack||Object.keys(ack).length!==4||
        ack.assignmentId!==c.assignmentId||ack.requestId!==c.requestId||
        ack.recordedRevision!==c.expectedRevision+1||ack.recordedAction!==c.action)return false;
      return await db.tx(async q=>{
        await q.query('select pg_advisory_xact_lock(hashtextextended($1, 0))',['order-contact:'+orderId]);
        if(await d.verifiedDeployment(q)!==true)return false;
        const start=await clock(q);
        const first=await d.lifecycle.authorize(q,{...a},structuredClone(c));
        if(!first||first.allowed!==true||first.actorId!==a.userId||first.scope.orderId!==orderId||
          first.scope.scopeEpoch!==c.scopeEpoch||!uuid(first.scope.clientId)||!uuid(first.scope.vehicleId))return false;
        const s={...first.scope};
        if(c.action==='propose'?a.userId!==s.clientId:c.action==='accept'?a.userId!==c.contactId:
          a.userId!==s.clientId&&a.userId!==c.contactId)return false;
        const rows=await q.query<OrderContactEvent>('select '+orderContactEventFields+
          ' from order_contact_events where order_id=$1 order by assignment_id,revision limit $2',[orderId,301]);
        if(rows.length>300)return false;
        const last=await d.lifecycle.authorize(q,{...a},structuredClone(c));
        if(!last||last.allowed!==true||last.actorId!==a.userId||last.scope.orderId!==s.orderId||
          last.scope.clientId!==s.clientId||last.scope.vehicleId!==s.vehicleId||last.scope.scopeEpoch!==s.scopeEpoch||
          await d.verifiedDeployment(q)!==true)return false;
        const at=await clock(q);
        if(at<start||!projectCompleteContactHistory(s,rows,at))return false;
        const found=rows.filter(e=>e.request_id===c.requestId);
        if(found.length!==1)return false;
        const e=found[0];
        return e.order_id===orderId&&e.client_id===s.clientId&&e.vehicle_id===s.vehicleId&&
          e.scope_epoch===s.scopeEpoch&&e.actor_id===a.userId&&e.assignment_id===c.assignmentId&&
          e.contact_id===c.contactId&&e.role==='driver'&&e.action===c.action&&
          e.revision===c.expectedRevision+1&&(c.action!=='propose'||e.expires_ms===String(c.expiresAt));
      });
    }catch{return false;}
  };
}
