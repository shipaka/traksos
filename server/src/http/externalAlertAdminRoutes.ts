import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,parse,type Router,type AuthedCtx} from './router.ts';
import {config} from '../config.ts';
import {listExternalCostAlerts,listExternalCostAssignees} from '../services/externalCostAlertAdminRead.ts';
import {updateExternalCostAlert} from '../services/externalCostAlertCases.ts';
const id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/);
const caseId=z.string().regex(/^external_cost_[0-9a-f]{64}$/);
const scope=z.object({accountingKey:id,serviceKey:id,currency:z.string().regex(/^[A-Z]{3}$/)}).strict();
const list=scope.extend({state:z.enum(['all','open','acknowledged','resolved']).default('all'),
  limit:z.coerce.number().int().min(1).max(100).default(30),after:caseId.optional()}).strict();
const command=z.object({scope,expectedRevision:z.number().int().safe().positive(),
  action:z.enum(['assign','acknowledge','resolve','reopen']),reason:z.string().trim().min(10).max(500),
  responsibleId:z.string().uuid().optional()}).strict().refine(x=>x.action==='assign'?!!x.responsibleId:x.responsibleId===undefined);
function query(q:URLSearchParams){
  const values:Record<string,string>=Object.create(null);
  q.forEach((v,k)=>{if(Object.prototype.hasOwnProperty.call(values,k))throw bad('invalid_query');values[k]=v;});
  return values;
}
export function registerExternalAlertAdminRoutes(r:Router,db:Db,readEnabled:boolean,manageEnabled:boolean){
  if(!readEnabled||config.sandboxInstance)return;
  r.get('/api/admin/external-costs/alerts',['admin'],async(c:AuthedCtx)=>{
    const {state,limit,after,...s}=parse(list,query(c.query));
    const page=await listExternalCostAlerts(db,c.user,s,state,limit,after);
    return {...page,canManage:manageEnabled&&page.canManage};
  });
  if(!manageEnabled)return;
  r.get('/api/admin/external-costs/alert-assignees',['admin'],(c:AuthedCtx)=>
    listExternalCostAssignees(db,c.user,parse(scope,query(c.query))));
  r.post('/api/admin/external-costs/alerts/:id/action',['admin'],async(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_query');
    const {scope:s,...cmd}=parse(command,c.body);
    const row=await updateExternalCostAlert(db,c.user,s,{...cmd,id:parse(caseId,c.params.id)});
    return {id:row.id,state:row.state,revision:row.revision};
  });
}
