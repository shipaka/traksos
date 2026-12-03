import {type Router,type AuthedCtx,bad,notFound} from './router.ts';
import {parseDistantBearer} from '../services/sosDistantPerformerGrant.ts';
import type {SosDistantExecutionReadiness} from '../services/sosDistantExecutionReadiness.ts';

/** Explicitly optional read-only route, not a payment or assignment command. */
export function registerSosDistantExecutionRoutes(router:Router,
  options?:{enabled:boolean;readiness:SosDistantExecutionReadiness}){
  if(options?.enabled!==true)return;
  router.get('/api/orders/:orderId/distant-offers/readiness',true,(ctx:AuthedCtx)=>{
    if(!ctx.user)throw notFound();
    if(ctx.query.toString()!==''||ctx.rawBody!=='')throw bad('validation');
    return options.readiness.inspect({id:ctx.user.id,bearer:parseDistantBearer(ctx.headers.authorization)},ctx.params.orderId);
  });
}
