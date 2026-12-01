import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,parse,type Router,type AuthedCtx} from './router.ts';
import {config} from '../config.ts';
import {LocalCommissionPlans} from '../services/localCommissionPlans.ts';
import {localCommissionInput} from './localCommissionPreviewRoutes.ts';
const base='/api/admin/commission-local-plans';
const id=z.string().uuid();
const save=z.object({requestKey:id,draft:localCommissionInput}).strict();
const action=z.object({revision:z.number().int().min(1).max(3),action:z.enum(['approve','stop']),
  reason:z.string().trim().min(10).max(500)}).strict();
const paging=z.object({limit:z.coerce.number().int().min(1).max(100).default(30),after:id.optional()}).strict();
function noQuery(c:AuthedCtx){if(c.query.toString())throw bad('invalid_query');}
function page(q:URLSearchParams){
  const values:Record<string,string>=Object.create(null);
  q.forEach((v,k)=>{if(Object.hasOwn(values,k))throw bad('invalid_query');values[k]=v;});
  return parse(paging,values);
}
export function registerLocalCommissionPlans(r:Router,db:Db,enabled=false){
  const available=enabled===true&&db.driver==='pg'&&!config.sandboxInstance;
  r.get(base+'/availability',['admin'],(c:AuthedCtx)=>{noQuery(c);return {available,activationSupported:false};});
  if(!available)return;
  const plans=new LocalCommissionPlans(db);
  r.get(base,['admin'],(c:AuthedCtx)=>{const p=page(c.query);return plans.list(c.user,p.limit,p.after);});
  r.post(base,['admin'],(c:AuthedCtx)=>{noQuery(c);const b=parse(save,c.body);return plans.save(c.user,b.requestKey,b.draft);});
  r.post(base+'/:id/review',['admin'],(c:AuthedCtx)=>{
    noQuery(c);const b=parse(action,c.body);return plans.review(c.user,parse(id,c.params.id),b.revision,b.action,b.reason);
  });
}
