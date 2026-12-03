import type {Db,Queryable} from '../db/index.ts';
import type {AuthService} from '../services/auth.ts';
import {sha256} from '../util.ts';
import {Router,notFound,HttpError,type AuthUser,type Ctx} from './router.ts';
import {createMechanicContactAuthority,mechanicContactAdapters,contactId} from '../services/orderContactMechanicAuthority.ts';
import {OrderContactMechanicService,type MechanicCaps} from '../services/orderContactMechanicService.ts';
import {parseOrderContactCommand} from '../services/orderContactLifecycle.ts';

export type MechanicPilotConfig={enabled?:boolean;db:Db;auth:Pick<AuthService,'authenticate'>;
  caps:MechanicCaps;identityKey:Buffer;verifiedDeployment(q:Queryable):Promise<boolean>};
const orderPath='/api/orders/:id/contact-mechanic',inboxPath='/api/me/contact-mechanic-invitations';
const personal=(u:AuthUser|null):u is AuthUser=>!!u&&contactId(u.id)&&u.status==='active'&&
  u.owner_id===null&&u.roles.length===1&&['client','driver'].includes(u.roles[0]);
export function registerOrderContactMechanicPilot(router:Router,c:MechanicPilotConfig){
  if(c.enabled!==true)return false;
  if(c.db.driver!=='pg'||typeof c.verifiedDeployment!=='function'||typeof c.auth?.authenticate!=='function')
    throw Error('canonical mechanic pilot dependencies required');
  if(router.match('GET',orderPath.replace(':id','test'))||router.match('POST',orderPath.replace(':id','test'))||
    router.match('GET',inboxPath))throw Error('mechanic contact routes already registered');
  const gate=c.verifiedDeployment.bind(c);
  const authority=createMechanicContactAuthority(gate),adapters=mechanicContactAdapters(authority);
  const service=new OrderContactMechanicService(c.db,{authority,lifecycle:adapters.lifecycle,
    caps:c.caps,identityKey:c.identityKey,verifiedDeployment:gate});
  const unavailable=()=>new HttpError(503,'contact_unavailable','Состояние не подтверждено. Обновите раздел.');
  async function actor(ctx:Ctx){
    const token=typeof ctx.headers.authorization==='string'?/^Bearer ([A-Za-z0-9_-]{43})$/.exec(ctx.headers.authorization)?.[1]:undefined;
    if(!token||!personal(ctx.user)||ctx.query.toString()!=='')throw notFound();
    const u=await c.auth.authenticate(token);
    if(!personal(u)||u.id!==ctx.user.id||u.roles[0]!==ctx.user.roles[0])throw notFound();
    return {token,role:u.roles[0],identity:{userId:u.id,sessionHash:sha256(token)}};
  }
  async function finish(a:Awaited<ReturnType<typeof actor>>){
    const u=await c.auth.authenticate(a.token);
    if(!personal(u)||u.id!==a.identity.userId||u.roles[0]!==a.role)throw unavailable();
  }
  router.get(orderPath,true,async(ctx:Ctx)=>{
    const a=await actor(ctx);
    if(!contactId(ctx.params.id)||ctx.rawBody!=='')throw notFound();
    const view=await service.view(a.identity,ctx.params.id);
    if(!view)throw notFound();
    await finish(a);return view;
  });
  router.post(orderPath,true,async(ctx:Ctx)=>{
    const a=await actor(ctx);
    if(!contactId(ctx.params.id)||typeof ctx.rawBody!=='string'||Buffer.byteLength(ctx.rawBody)>4096||
      typeof ctx.headers['content-type']!=='string'||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(ctx.headers['content-type']))throw notFound();
    const command=parseOrderContactCommand(ctx.body);
    if(command.role!=='mechanic'||command.orderId!==ctx.params.id)throw notFound();
    const ack=await service.execute(a.identity,command);
    await finish(a);return ack;
  });
  router.get(inboxPath,true,async(ctx:Ctx)=>{
    const a=await actor(ctx);
    if(ctx.rawBody!=='')throw notFound();
    const items=await service.inbox(a.identity);
    if(!items)throw notFound();
    await finish(a);return {items};
  });
  return true;
}
