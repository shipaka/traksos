import {z} from 'zod';
import {Router,HttpError,notFound,type Ctx,type AuthUser} from './router.ts';
import {sha256} from '../util.ts';
import type {AuthService} from '../services/auth.ts';
import {parseOrderContactCommand,type ContactActor,type OrderContactCommand,type OrderContactLifecycle} from '../services/orderContactLifecycle.ts';
import type {OrderContactDriverView,DriverContactView} from '../services/orderContactDriverView.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const epoch=z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/);
const millis=z.number().int().min(0).max(8_640_000_000_000_000);
const viewDto=z.object({orderId:id,scopeEpoch:epoch,contactId:id,viewer:z.enum(['owner','driver']),
  state:z.enum(['empty','pending','accepted','expired']),assignmentId:id.nullable(),
  revision:z.union([z.literal(0),z.literal(1),z.literal(2)]),expiresAt:millis.nullable(),
  canPropose:z.boolean(),canAccept:z.boolean(),canRevoke:z.boolean()}).strict();
const ackDto=z.object({assignmentId:id,requestId:id,recordedRevision:z.number().int().min(1).max(3),
  recordedAction:z.enum(['propose','accept','revoke'])}).strict();
type Ack=z.infer<typeof ackDto>;
type Lane='read'|'change'|'withdraw';
type Disclosure={kind:'view';view:DriverContactView}|{kind:'receipt';command:OrderContactCommand;ack:Ack};
export interface ContactDriverHttpPolicy {
  /** Independent live primary-session and release gate, including preview/demo denial.
   * Must not infer permission from a successful read or write response. */
  admit(actor:ContactActor,orderId:string,lane:Lane):Promise<boolean>;
  /** Durable atomic limits across instances: separate withdrawal capacity.
   * Count attempts, not just successes; never expose tokens or account IDs in errors. */
  reserve(actor:ContactActor,orderId:string,lane:Lane):Promise<boolean>;
  /** Fresh independent exact scope/result disclosure permission. For a receipt,
   * validate the recorded event and actor, not the current non-revoked view. */
  disclose(actor:ContactActor,orderId:string,result:Disclosure):Promise<boolean>;
}
type Dependencies={auth:Pick<AuthService,'authenticate'>;view:Pick<OrderContactDriverView,'read'>;
  lifecycle:Pick<OrderContactLifecycle,'execute'>;policy:ContactDriverHttpPolicy;enabled?:boolean};
const path='/api/orders/:id/contact-driver';
class CommandConflict extends Error {}
const unavailable=()=>new HttpError(503,'contact_unavailable','Операция недоступна. Обновите состояние.');
function role(u:AuthUser|null):'owner'|'driver'|null{
  if(!u||u.status!=='active'||!id.safeParse(u.id).success||u.roles?.length!==1)return null;
  if(u.roles[0]==='client'&&u.owner_id===null)return 'owner';
  if(u.roles[0]==='driver'&&id.safeParse(u.owner_id).success)return 'driver';
  return null;
}
function validateView(raw:unknown,actor:ContactActor,orderId:string,viewer:'owner'|'driver'):DriverContactView|null{
  const p=viewDto.safeParse(raw);if(!p.success)return null;
  const v=p.data;
  if(v.orderId!==orderId||v.viewer!==viewer||
     (viewer==='driver'?v.contactId!==actor.userId:v.contactId===actor.userId))return null;
  if(v.state==='empty')return viewer==='owner'&&v.assignmentId===null&&v.revision===0&&v.expiresAt===null&&
    v.canPropose&&!v.canAccept&&!v.canRevoke?v:null;
  if(!v.assignmentId||v.expiresAt===null||v.canPropose||!v.canRevoke||
    v.canAccept!==(v.state==='pending'&&viewer==='driver')||
    (v.state==='pending'?v.revision!==1:v.state==='accepted'?v.revision!==2:!([1,2].includes(v.revision))))return null;
  return v;
}
/** Explicit opt-in; route registration does not enable any database migration.
 * No contact delivery, phone lookup, payment privilege, or fallback endpoint. */
export function registerOrderContactDriverRoutes(router:Router,d:Dependencies):boolean{
  if(d.enabled!==true)return false;
  if(!d.auth?.authenticate||!d.view?.read||!d.lifecycle?.execute||
    !d.policy?.admit||!d.policy?.reserve||!d.policy?.disclose)throw Error('contact HTTP dependencies required');
  if(router.match('GET',path.replace(':id','test'))||router.match('POST',path.replace(':id','test')))
    throw Error('contact driver route already registered');
  async function actor(ctx:Ctx){
    const token=typeof ctx.headers.authorization==='string'?
      /^Bearer ([A-Za-z0-9_-]{43})$/.exec(ctx.headers.authorization)?.[1]:undefined;
    if(!token||!id.safeParse(ctx.params.id).success||ctx.query.toString()!==''||!ctx.user)throw notFound();
    const u=await d.auth.authenticate(token);const viewer=role(u);
    if(!u||!viewer||u.id!==ctx.user.id||role(ctx.user)!==viewer||u.owner_id!==ctx.user.owner_id)throw notFound();
    return {token,viewer,ownerId:u.owner_id,identity:{userId:u.id,sessionHash:sha256(token)}};
  }
  async function admit(a:Awaited<ReturnType<typeof actor>>,orderId:string,lane:Lane){
    if(await d.policy.admit({...a.identity},orderId,lane)!==true)throw notFound();
    if(await d.policy.reserve({...a.identity},orderId,lane)!==true)
      throw new HttpError(429,'contact_rate_limit','Повторите позже.');
    if(await d.policy.admit({...a.identity},orderId,lane)!==true)throw notFound();
  }
  async function finish(a:Awaited<ReturnType<typeof actor>>,orderId:string,lane:Lane,result:Disclosure){
    if(await d.policy.disclose({...a.identity},orderId,structuredClone(result))!==true)throw unavailable();
    const live=await d.auth.authenticate(a.token);
    if(!live||live.id!==a.identity.userId||role(live)!==a.viewer||live.owner_id!==a.ownerId||
       await d.policy.admit({...a.identity},orderId,lane)!==true)throw unavailable();
  }
  router.get(path,true,async(ctx:Ctx)=>{
    try{
      const a=await actor(ctx),orderId=ctx.params.id;
      if(ctx.rawBody!==''||ctx.body!==undefined&&ctx.body!==null&&
         (typeof ctx.body!=='object'||Array.isArray(ctx.body)||Object.keys(ctx.body).length!==0))throw notFound();
      await admit(a,orderId,'read');
      const v=validateView(await d.view.read({...a.identity},orderId),a.identity,orderId,a.viewer);
      if(!v)throw notFound();
      await finish(a,orderId,'read',{kind:'view',view:v});
      return v;
    }catch(e){if(e instanceof HttpError&&[404,429].includes(e.status))throw new HttpError(e.status,e.status===404?'not_found':'contact_rate_limit');throw unavailable();}
  });
  router.post(path,true,async(ctx:Ctx)=>{
    let started=false;
    try{
      const a=await actor(ctx),orderId=ctx.params.id;
      if(typeof ctx.headers['content-type']!=='string'||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(ctx.headers['content-type'])||
         typeof ctx.rawBody!=='string'||Buffer.byteLength(ctx.rawBody,'utf8')>4096)throw new HttpError(400,'contact_command_invalid');
      const c=parseOrderContactCommand(ctx.body);
      if(c.orderId!==orderId||c.role!=='driver'||(a.viewer==='driver'&&c.contactId!==a.identity.userId)||
         (a.viewer==='owner'&&c.contactId===a.identity.userId)||
         (c.action==='propose'&&a.viewer!=='owner')||(c.action==='accept'&&a.viewer!=='driver'))throw notFound();
      const lane:Lane=c.action==='revoke'?'withdraw':'change';
      await admit(a,orderId,lane);
      started=true;
      let raw:unknown;
      try{raw=await d.lifecycle.execute({...a.identity},structuredClone(c));}
      catch(e){
        // Only the canonical transaction's own conflict is a definite conflict.
        if(e instanceof HttpError&&e.status===409)throw new CommandConflict();
        throw e;
      }
      const p=ackDto.safeParse(raw);
      if(!p.success||p.data.assignmentId!==c.assignmentId||p.data.requestId!==c.requestId||
         p.data.recordedAction!==c.action||p.data.recordedRevision!==c.expectedRevision+1)throw unavailable();
      await finish(a,orderId,lane,{kind:'receipt',command:c,ack:p.data});
      return p.data;
    }catch(e){
      // After dispatch a failure may mean a committed write with a lost ACK.
      // Never claim rollback or encourage a new request ID.
      if(!started&&e instanceof HttpError&&[400,404,429].includes(e.status))
        throw new HttpError(e.status,e.status===400?'contact_command_invalid':e.status===404?'not_found':'contact_rate_limit');
      if(started&&e instanceof CommandConflict)throw new HttpError(409,'contact_conflict','Обновите состояние.');
      throw unavailable();
    }
  });
  return true;
}
