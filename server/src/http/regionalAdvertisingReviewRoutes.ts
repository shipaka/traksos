import {config} from '../config.ts';
import {bad,forbidden,HttpError,type Ctx,type Router} from './router.ts';
import {readRegionalAdvisory,type RegionalAdvisoryProvider} from '../services/regionalAdvertisingDisclosure.ts';

export type RegionalAdvertisingReviewDependencies={
  enabled:boolean;
  provider:RegionalAdvisoryProvider;
  // Must validate the actual bearer session, permanent admin authority and
  // explicit financial/analytics permission, not only cached ctx.user.
  authorize(ctx:Ctx):Promise<boolean>;
  now?:()=>Date;
};
// Unmounted; absent by default. No arbitrary region/period filters or export.
export function registerRegionalAdvertisingReviewRoutes(router:Router,deps?:RegionalAdvertisingReviewDependencies){
  if(deps?.enabled!==true||config.sandboxInstance)return;
  router.get('/api/admin/regional-demand/advertising-review',['admin'],async(ctx:Ctx)=>{
    const actor=ctx.user;
    if(!actor||actor.status!=='active'||actor.owner_id||!actor.roles.includes('admin'))throw forbidden();
    if([...ctx.query.keys()].length)throw bad('regional_advertising_filters','Параметры не допускаются');
    const result=await readRegionalAdvisory(deps.provider,actor.id,()=>deps.authorize(ctx),deps.now);
    if(result.status==='denied')throw forbidden();
    if(result.status==='limited')throw new HttpError(429,'regional_advertising_limit','Повторите позже');
    if(result.status!=='ok')return {status:'unavailable' as const};
    return result.report;
  });
}
