import {type Router,type AuthedCtx,bad,notFound} from './router.ts';
import {parseDistantBearer,type SosDistantPerformerGrant} from '../services/sosDistantPerformerGrant.ts';

import type {SosDistantPerformerInbox} from '../services/sosDistantPerformerInbox.ts';

export interface DistantPerformerRoutesOptions {
  enabled:boolean;
  service:SosDistantPerformerGrant;
  inbox?:SosDistantPerformerInbox;
}
/** Separate performer endpoints; never a general order discovery or publish API.
 * Root mounting and bounded raw-body/duplicate-key ingress are later gates. */
export function registerDistantPerformerRoutes(router:Router,options?:DistantPerformerRoutesOptions){
  if(options?.enabled!==true)return;
  const service=options.service;
  const actor=(ctx:AuthedCtx)=>{
    if(!ctx.user)throw notFound();
    if(ctx.query.toString()!==''||Buffer.byteLength(ctx.rawBody,'utf8')>4096||
      ctx.headers['content-type']?.split(';')[0].trim().toLowerCase()!=='application/json')throw bad('validation');
    return {id:ctx.user.id,bearer:parseDistantBearer(ctx.headers.authorization)};
  };
  const inbox=options.inbox;
  if(inbox)router.post('/api/performer/distant-offers/inbox',true,(ctx:AuthedCtx)=>inbox.list(actor(ctx),ctx.body));
  router.post('/api/performer/distant-offers/preview',true,(ctx:AuthedCtx)=>service.preview(actor(ctx),ctx.body));
  router.post('/api/performer/distant-offers/confirm',true,(ctx:AuthedCtx)=>service.confirm(actor(ctx),ctx.body));
  router.post('/api/performer/distant-offers/withdraw',true,(ctx:AuthedCtx)=>service.withdraw(actor(ctx),ctx.body));
}
