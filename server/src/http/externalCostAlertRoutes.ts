import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,parse,forbidden,type Router,type AuthedCtx} from './router.ts';
import {listExternalCostAlerts,readExternalCostAlert,readExternalCostAlertHistory} from '../services/externalCostAlertRead.ts';
import {updateExternalCostAlert} from '../services/externalCostAlertCases.ts';

const id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/);
const scope=z.object({accountingKey:id,serviceKey:id,currency:z.string().regex(/^[A-Z]{3}$/)});
const limit=z.string().regex(/^[1-9][0-9]{0,2}$/).transform(Number).pipe(z.number().int().max(100));
const list=scope.extend({filter:z.enum(['active','resolved','all']).optional(),limit:limit.optional()}).strict();
const history=scope.extend({limit:limit.optional()}).strict();
const command=z.object({expectedRevision:z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  action:z.enum(['assign','acknowledge','resolve','reopen']),reason:z.string().trim().min(10).max(500),
  responsibleId:z.string().uuid().optional()}).strict();
function query(c:AuthedCtx){
  const values:Record<string,string>=Object.create(null);
  c.query.forEach((v,k)=>{
    if(Object.hasOwn(values,k))throw bad('invalid_query','Повтор параметра.');
    values[k]=v;
  });
  return values;
}
/** Opt-in registrar only. Do not mount until rollout/ACL policy is approved.
 * Read and mutations are independently gated; no import, scope grants or scan API.
 */
export function registerExternalCostAlertRoutes(r:Router,db:Db,enabled:()=>{read:boolean;review:boolean}){
  const requireRead=()=>{if(!enabled().read)throw forbidden();};
  r.get('/api/admin/external-cost-alerts',['admin'],(c:AuthedCtx)=>{
    requireRead();
    const {filter,limit,...s}=parse(list,query(c));
    return listExternalCostAlerts(db,c.user,s,filter,limit);
  });
  r.get('/api/admin/external-cost-alerts/:id',['admin'],(c:AuthedCtx)=>{
    requireRead();
    return readExternalCostAlert(db,c.user,parse(scope.strict(),query(c)),c.params.id);
  });
  r.get('/api/admin/external-cost-alerts/:id/history',['admin'],(c:AuthedCtx)=>{
    requireRead();
    const {limit,...s}=parse(history,query(c));
    return readExternalCostAlertHistory(db,c.user,s,c.params.id,limit);
  });
  r.post('/api/admin/external-cost-alerts/:id/review',['admin'],(c:AuthedCtx)=>{
    const flags=enabled();
    if(!flags.read||!flags.review)throw forbidden();
    return updateExternalCostAlert(db,c.user,parse(scope.strict(),query(c)),{id:c.params.id,...parse(command,c.body)});
  });
}
