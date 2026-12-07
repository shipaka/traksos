import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,parse,type Router,type AuthedCtx} from './router.ts';
import {PlannedOrderIntentService} from '../services/plannedOrderIntent.ts';

const root='/api/planned-visits/intents';
const statuses=z.enum(['all','awaiting_owner','owner_allowed','rejected']);
const services=z.enum(['electric','diag','air','autonomy','tyre','hydraulics','tow']);
const request=z.object({vehicleId:z.string().uuid(),service:services,
  startsAt:z.string().max(24),endsAt:z.string().max(24),requestKey:z.string().min(16).max(100)}).strict();
const decision=z.object({version:z.number().int().positive(),allow:z.boolean()}).strict();

function receipt(row:{id:string;status:string;version:number}){
  return {kind:'planned_intent' as const,id:row.id,status:row.status,version:row.version};
}
export function registerPlannedVisitIntentRoutes(r:Router,db:Db,requested:boolean,now:()=>Date){
  const enabled=requested&&db.driver==='pg';
  if(!enabled)return false;
  const svc=new PlannedOrderIntentService(db,now);
  const roles=['client','driver'];
  r.get(root,roles,(c:AuthedCtx)=>{
    const seen=new Set<string>();
    for(const [key] of c.query){
      if(!['status','page'].includes(key)||seen.has(key))throw bad('bad_planned_query','Проверьте параметры списка');
      seen.add(key);
    }
    const page=c.query.get('page')??'1';
    if(!/^[1-9][0-9]{0,4}$/.test(page))throw bad('bad_planned_page','Выберите страницу');
    return svc.list(c.user,parse(statuses,c.query.get('status')??'all'),Number(page));
  });
  r.post(root,roles,async(c:AuthedCtx)=>receipt(await svc.request(c.user,parse(request,c.body))));
  r.post(root+'/:id/decision',roles,async(c:AuthedCtx)=>{
    const b=parse(decision,c.body);
    return receipt(await svc.decide(c.user,parse(z.string().uuid(),c.params.id),b.version,b.allow));
  });
  return true;
}
