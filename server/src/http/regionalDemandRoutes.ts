import {bad,forbidden,type Ctx,type Router} from './router.ts';
import type {createRegionalDemandScopeRegistry} from '../services/regionalDemandScopeRegistry.ts';

type Registry=ReturnType<typeof createRegionalDemandScopeRegistry>;
function admin(ctx:Ctx){
  if(!ctx.user||ctx.user.status!=='active'||!ctx.user.roles.includes('admin'))throw forbidden();
  return ctx.user.id;
}
function period(query:URLSearchParams){
  const keys=[...query.keys()];
  if(keys.length!==2||query.getAll('from').length!==1||query.getAll('until').length!==1)
    throw bad('invalid_report_period','Укажите только from и until в UTC');
  function utc(value:string|null){
    if(!value||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.000)?Z$/.test(value))
      throw bad('invalid_report_period','Укажите дату и время в UTC');
    const date=new Date(value);
    if(!Number.isFinite(+date)||date.toISOString()!==value.replace(/(?<!\.000)Z$/,'.000Z'))
      throw bad('invalid_report_period','Некорректная дата');
    return date;
  }
  const from=utc(query.get('from')),until=utc(query.get('until'));
  if(+until<=+from||+until-+from>30*86400000)
    throw bad('invalid_report_period','Период до 30 суток');
  return {from,until};
}

// Explicit registration only; no app wiring or production enablement here.
// Registry independently checks live permanent admin ACL and trusted config.
export function registerRegionalDemandRoutes(router:Router,registry:Registry){
  router.get('/api/admin/regional-demand/scopes',['admin'],async(ctx:Ctx)=>{
    const actorId=admin(ctx);
    if([...ctx.query.keys()].length)throw bad('invalid_scope','Параметры не допускаются');
    return {scopes:await registry.list(actorId)};
  });
  router.get('/api/admin/regional-demand/scopes/:scopeId/report',['admin'],async(ctx:Ctx)=>{
    const actorId=admin(ctx);
    const {from,until}=period(ctx.query);
    return registry.read(actorId,ctx.params.scopeId,from,until);
  });
}
