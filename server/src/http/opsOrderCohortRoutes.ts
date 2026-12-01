import {buildOpsReviewAdvice,validateOpsAdvicePolicy,type ReviewPolicy} from '../domain/opsReviewAdvice.ts';
import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,parse,type Router,type AuthedCtx} from './router.ts';
import {config} from '../config.ts';
import {readOpsOrderCohort} from '../services/opsOrderCohortRead.ts';
const base='/api/admin/demand/cohort';
const request=z.object({startDay:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDayExclusive:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),waitMinutes:z.number().int().min(5).max(120)}).strict();
function day(s:string){
  const n=Date.parse(s+'T00:00:00Z');
  if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==s)throw bad('invalid_cohort_day');
  return new Date(n-3*3600000);
}
export function registerOpsOrderCohort(r:Router,db:Db,enabled=false,now=()=>new Date(),policy?:ReviewPolicy){
  const available=enabled===true&&db.driver==='pg'&&!config.sandboxInstance;
  r.get(base+'/availability',['admin'],()=>({available}));
  if(!available)return;
  const approved=policy===undefined?undefined:structuredClone(policy);
  if(approved)validateOpsAdvicePolicy(approved);
  r.post(base,['admin'],async(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_query');
    const p=parse(request,c.body);
    const report=await readOpsOrderCohort(db,c.user,day(p.startDay),day(p.endDayExclusive),p.waitMinutes,now);
    return {...report,advice:buildOpsReviewAdvice(report,approved)};
  });
}
