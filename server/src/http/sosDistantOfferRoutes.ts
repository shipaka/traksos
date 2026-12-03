import type {AuthedCtx, Router} from './router.ts';
import {bad, notFound} from './router.ts';
import type {SosDistantOfferStore} from '../services/sosDistantOfferStore.ts';

export interface SosDistantRoutesOptions {
  enabled:boolean;
  store:SosDistantOfferStore;
}

/** Optional registrar, deliberately not mounted in app.ts.
 * No public publishing, no arbitrary price lookup, no dispatch or payment. */
export function registerSosDistantOfferRoutes(router:Router, options?:SosDistantRoutesOptions){
  if(options?.enabled!==true)return;
  const store=options.store;
  router.get('/api/orders/:orderId/distant-offers',true,async(ctx:AuthedCtx)=>{
    if(!ctx.user)throw notFound();
    if(ctx.query.toString()!=='')throw bad('validation');
    return store.list(ctx.user.id,ctx.params.orderId);
  });
  router.post('/api/orders/:orderId/distant-offers/decision',true,async(ctx:AuthedCtx)=>{
    if(!ctx.user)throw notFound();
    if(ctx.query.toString()!==''||Buffer.byteLength(ctx.rawBody,'utf8')>4096)throw bad('validation');
    if(ctx.headers['content-type']?.split(';')[0].trim().toLowerCase()!=='application/json')
      throw bad('validation');
    return store.decide(ctx.user.id,ctx.params.orderId,ctx.body);
  });
}
