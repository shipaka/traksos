import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Router,Ctx,AuthUser} from './router.ts';
import type {createOrderLocationWorkflow} from '../services/orderLocationWorkflow.ts';
import type {LocationIssueScope} from '../services/orderLocationProposalStore.ts';
import type {LocationCurrentView} from '../services/orderLocationReadStore.ts';
import type {RoadLocation} from '../domain/orderLocationConsent.ts';

export const ORDER_LOCATION_PATH='/api/orders/:id/location-change';
type Workflow=ReturnType<typeof createOrderLocationWorkflow>;
export type LocationHttpLane='read'|'prepare'|'issue'|'approve'|'withdraw';
export interface OrderLocationHttpDeps {
  auth:{authenticate(token:string):Promise<AuthUser|null>};
  workflow:Workflow;
  // Must enforce durable actor/session AND order admission budgets. Keep a
  // separate protected lane for reject/cancel. No permissive default.
  budget:{reserve(scope:Readonly<LocationIssueScope>,lane:LocationHttpLane):Promise<boolean>};
}
export interface OrderLocationRouteConfig {
  enabled?:boolean;schemaReady?:boolean;production:boolean;sandbox:boolean;
}
const unavailable={kind:'unavailable'} as const;
const uuid=z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const request=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{7,99}$/);
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const location=z.object({lat:z.number().finite().min(-90).max(90),lng:z.number().finite().min(-180).max(180),
  regionId:z.enum(['spb','lo']),zoneId:z.string().regex(/^[a-z0-9]{1,32}$/)}).strict()
  .refine(p=>p.lat!==0||p.lng!==0);
const proposalBody=z.object({requestId:request,location}).strict();
const decisionBody=z.object({requestId:request,proposalId:uuid,proposalDigest:digest,
  action:z.enum(['approve','reject','cancel'])}).strict();

function role(u:AuthUser|null|undefined):'owner'|'performer'|null{
  if(!u||!uuid.safeParse(u.id).success||u.status!=='active'||u.owner_id!==null||!Array.isArray(u.roles))return null;
  if(u.roles.length===1&&u.roles[0]==='client')return 'owner';
  if(u.roles.length===1&&['master','tow'].includes(u.roles[0]))return 'performer';
  if(u.roles.length===2&&u.roles.includes('master')&&u.roles.includes('service'))return 'performer';
  return null;
}
function credential(c:Ctx):{token:string;scope:Readonly<LocationIssueScope>;role:'owner'|'performer'}|null{
  const actorRole=role(c.user);
  if(!actorRole||!c.user||!uuid.safeParse(c.params.id).success||c.query.toString()!==''||
    typeof c.rawBody!=='string'||Buffer.byteLength(c.rawBody,'utf8')>2048)return null;
  // Unlike the legacy generic bearer helper, never accept a query token.
  const h=c.req.headers.authorization;
  const token=typeof h==='string'?/^Bearer ([A-Za-z0-9_-]{43})$/.exec(h)?.[1]:undefined;
  if(!token)return null;
  const bytes=Buffer.from(token,'base64url');
  if(bytes.length!==32||bytes.toString('base64url')!==token)return null;
  return {token,role:actorRole,scope:Object.freeze({orderId:c.params.id,actorId:c.user.id,
    sessionHash:createHash('sha256').update(token).digest('hex')})};
}
type Credential=NonNullable<ReturnType<typeof credential>>;
async function live(d:OrderLocationHttpDeps,x:Credential):Promise<boolean>{
  const u=await d.auth.authenticate(x.token);
  return u?.id===x.scope.actorId&&role(u)===x.role;
}
async function admitted(d:OrderLocationHttpDeps,x:Credential,lane:LocationHttpLane):Promise<boolean>{
  return await live(d,x)&&await d.budget.reserve(x.scope,lane)===true;
}
function jsonBody(c:Ctx):boolean{
  const h=c.req.headers['content-type'];
  return c.rawBody.length>0&&typeof h==='string'&&/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(h);
}
const point=(p:RoadLocation):RoadLocation=>({lat:p.lat,lng:p.lng,regionId:p.regionId,zoneId:p.zoneId});
function projectCurrent(v:LocationCurrentView,x:Credential){
  if(v.kind!=='current'||v.role!==x.role||v.canApply!==false)return unavailable;
  return {kind:'current' as const,proposalId:v.proposalId,proposalDigest:v.proposalDigest,role:v.role,state:v.state,
    ownerApproved:v.ownerApproved,performerApproved:v.performerApproved,previousLocation:point(v.previousLocation),
    nextLocation:point(v.nextLocation),oldCallOut:v.oldCallOut,newCallOut:v.newCallOut,currency:v.currency,
    expiresAtMs:v.expiresAtMs,observedAtMs:v.observedAtMs,canApproveOrReject:v.canApproveOrReject,canCancel:v.canCancel,
    canApply:false as const};
}
export async function readOrderLocation(c:Ctx,d:OrderLocationHttpDeps){
  const x=credential(c);if(!x||c.rawBody!=='')return unavailable;
  try{
    if(!await admitted(d,x,'read'))return unavailable;
    const r=await d.workflow.read(x.scope);
    return await live(d,x)?projectCurrent(r,x):unavailable;
  }catch{return unavailable;}
}
export async function prepareOrderLocation(c:Ctx,d:OrderLocationHttpDeps){
  const x=credential(c),b=proposalBody.safeParse(c.body);
  if(!x||x.role!=='owner'||!b.success||!jsonBody(c))return unavailable;
  try{
    if(!await admitted(d,x,'prepare'))return unavailable;
    const r=await d.workflow.prepare(x.scope,b.data);
    if(!await live(d,x)||r.kind==='blocked')return unavailable;
    const p=r.quote;
    if(p.orderId!==x.scope.orderId||!uuid.safeParse(p.quoteId).success||p.currency!=='RUB')return unavailable;
    return {kind:r.kind,quoteId:p.quoteId,nextLocation:point(p.location),callOut:p.callOut,currency:p.currency,
      issuedAtMs:p.issuedAtMs,expiresAtMs:p.expiresAtMs,canApply:false as const};
  }catch{return unavailable;}
}
export async function issueOrderLocation(c:Ctx,d:OrderLocationHttpDeps){
  const x=credential(c),b=proposalBody.safeParse(c.body);
  if(!x||x.role!=='owner'||!b.success||!jsonBody(c))return unavailable;
  try{
    if(!await admitted(d,x,'issue'))return unavailable;
    const r=await d.workflow.issue(x.scope,b.data);
    if(!await live(d,x)||r.kind==='blocked')return unavailable;
    const p=r.proposal;
    if(p.orderId!==x.scope.orderId||p.ownerId!==x.scope.actorId||!uuid.safeParse(p.proposalId).success||
      !digest.safeParse(p.digest).success||p.currency!=='RUB')return unavailable;
    // Do not infer pending/approved from the issue receipt: an exact replay
    // may already have decisions. Clients must read current state separately.
    return {kind:r.kind,proposalId:p.proposalId,proposalDigest:p.digest,previousLocation:point(p.previousLocation),
      nextLocation:point(p.nextLocation),oldCallOut:p.oldCallOut,newCallOut:p.newCallOut,currency:p.currency,
      expiresAtMs:p.expiresAtMs,canApply:false as const};
  }catch{return unavailable;}
}
export async function decideOrderLocation(c:Ctx,d:OrderLocationHttpDeps){
  const x=credential(c),b=decisionBody.safeParse(c.body);
  if(!x||!b.success||!jsonBody(c))return unavailable;
  const {proposalId,requestId,proposalDigest,action}=b.data;
  try{
    if(!await admitted(d,x,action==='approve'?'approve':'withdraw'))return unavailable;
    const r=await d.workflow.record({...x.scope,proposalId},{requestId,proposalDigest,action});
    if(!await live(d,x)||r.kind==='blocked')return unavailable;
    return {kind:r.kind,proposalId,state:r.state,sequence:r.sequence,canApply:false as const};
  }catch{return unavailable;}
}
/** Not mounted in app.ts. Only explicit production primary/schema-ready
 * rollout after full review; T6 additionally rejects preview/staff/deleted
 * accounts inside the transaction. No route for applying a change. */
export function registerOrderLocationRoutes(r:Router,d:OrderLocationHttpDeps,c:OrderLocationRouteConfig){
  if(c.enabled!==true||c.schemaReady!==true||c.production!==true||c.sandbox!==false||
    d.workflow.applyAvailable!==false)return;
  r.get(ORDER_LOCATION_PATH,true,(ctx:Ctx)=>readOrderLocation(ctx,d));
  r.post(ORDER_LOCATION_PATH+'/prepare',true,(ctx:Ctx)=>prepareOrderLocation(ctx,d));
  r.post(ORDER_LOCATION_PATH+'/issue',true,(ctx:Ctx)=>issueOrderLocation(ctx,d));
  r.post(ORDER_LOCATION_PATH+'/decision',true,(ctx:Ctx)=>decideOrderLocation(ctx,d));
}
