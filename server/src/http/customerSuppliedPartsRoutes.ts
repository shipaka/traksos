import { z } from 'zod';
import { Router, HttpError, bad, forbidden, notFound, type AuthedCtx } from './router.ts';
import type { AuthService } from '../services/auth.ts';
import { sha256 } from '../util.ts';
import type { CustomerSuppliedPartsStore, PartsActor } from '../services/customerSuppliedPartsStore.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const int=z.number().int().min(0).max(500);
const item=z.object({id,name:z.string().min(1).max(200),article:z.string().min(1).max(100).nullable(),
  quantity:z.number().int().min(1).max(10000),condition:z.enum(['new','used','damaged','unknown']),photoIds:z.array(id).max(5)}).strict();
const review=z.object({partId:id,decision:z.enum(['compatible','incompatible','inspection_required']),note:z.string().min(1).max(500).nullable()}).strict();
const common={requestId:id,expectedRevision:int,scopeEpoch:id};
const command=z.discriminatedUnion('action',[
  z.object({...common,action:z.literal('replace'),items:z.array(item).max(50)}).strict(),
  z.object({...common,action:z.literal('review'),assignmentEpoch:id,review}).strict()
]);
const view=z.object({scopeEpoch:id,assignmentEpoch:id.nullable(),revision:int,listRevision:int,items:z.array(item).max(50),
  reviews:z.array(review.extend({atMs:z.number().int().min(0).max(8640000000000000)})).max(50),
  canReplace:z.boolean(),canReview:z.boolean()}).strict().refine(v=>
    v.listRevision<=v.revision&&v.canReplace!==v.canReview&&v.canReview===(v.assignmentEpoch!==null)&&
    (v.revision!==0||v.listRevision===0&&v.items.length===0&&v.reviews.length===0)&&
    new Set(v.items.map(p=>p.id)).size===v.items.length&&
    new Set(v.reviews.map(p=>p.partId)).size===v.reviews.length&&
    v.reviews.every(r=>v.items.some(p=>p.id===r.partId)));
const ack=z.object({recordedRevision:int.min(1),duplicate:z.boolean()}).strict();
export interface CustomerPartsRouteGate {
  /** Mandatory deployment/runtime gate: deny sandbox, preview and incomplete providers. */
  enabled():boolean;
  /** Shared persistent admission limit, consumed before history work. */
  admit(actor:PartsActor,orderId:string,lane:'read'|'write'):Promise<boolean>;
}
export function registerCustomerSuppliedPartsRoutes(router:Router,auth:Pick<AuthService,'authenticate'>,
  store:Pick<CustomerSuppliedPartsStore,'read'|'execute'>,gate:CustomerPartsRouteGate){
  if(typeof gate?.enabled!=='function'||typeof gate?.admit!=='function')throw Error('parts gate required');
  const path='/api/orders/:id/customer-parts';
  async function actor(ctx:AuthedCtx){
    if(gate.enabled()!==true)throw notFound();
    const m=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(typeof ctx.headers.authorization==='string'?ctx.headers.authorization:'');
    if(!m||!ctx.user||!id.safeParse(ctx.params.id).success||ctx.query.toString())throw forbidden();
    const u=await auth.authenticate(m[1]);
    if(!u||u.id!==ctx.user.id||u.status!=='active'||u.roles.length!==1||!['client','driver','master'].includes(u.roles[0]))throw forbidden();
    return {token:m[1],role:u.roles[0],actor:{userId:u.id,sessionHash:sha256(m[1])}};
  }
  async function recheck(a:Awaited<ReturnType<typeof actor>>){
    const u=await auth.authenticate(a.token);
    if(gate.enabled()!==true||!u||u.id!==a.actor.userId||u.status!=='active'||u.roles.length!==1||u.roles[0]!==a.role)throw forbidden();
  }
  router.get(path,true,async(ctx:AuthedCtx)=>{
    const a=await actor(ctx);
    if(await gate.admit(a.actor,ctx.params.id,'read')!==true)throw new HttpError(429,'customer_parts_limit');
    const data=view.parse(await store.read(a.actor,ctx.params.id));
    if((a.role==='master')!==data.canReview)throw forbidden();
    await recheck(a);
    return data;
  });
  router.post(path,true,async(ctx:AuthedCtx)=>{
    const a=await actor(ctx);
    if(typeof ctx.rawBody!=='string'||Buffer.byteLength(ctx.rawBody)>100000)throw new HttpError(413,'too_large');
    const c=command.safeParse(ctx.body);
    if(!c.success)throw bad('customer_parts_invalid');
    if((a.role==='master')!==(c.data.action==='review'))throw forbidden();
    if(await gate.admit(a.actor,ctx.params.id,'write')!==true)throw new HttpError(429,'customer_parts_limit');
    const result=ack.parse(await store.execute(a.actor,ctx.params.id,c.data));
    if(result.recordedRevision!==c.data.expectedRevision+1)throw Error('unexpected parts receipt');
    await recheck(a);
    return result;
  });
}
