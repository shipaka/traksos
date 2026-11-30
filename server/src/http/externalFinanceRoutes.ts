import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,forbidden,parse,type Router,type AuthedCtx} from './router.ts';
import {config} from '../config.ts';
import {readExternalExpenseRollup} from '../services/externalExpenseRollupRead.ts';
import {registerExternalCostAdminRoutes} from './externalCostAdminRoutes.ts';
import {ExternalCostPgSource} from '../services/externalCostPgSource.ts';

const id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/);
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const schema=z.object({accountingKey:id,currency:z.string().regex(/^[A-Z]{3}$/),
  startDay:day,endDay:day,serviceKeys:z.array(id).min(1).max(100)
    .refine(x=>new Set(x).size===x.length)}).strict();
type Scope={accountingKey:string;serviceKey:string;currency:string};

export function registerExternalFinanceRoutes(r:Router,db:Db,enabled:boolean){
  // No expense endpoints, including comparison, are mounted without an
  // explicit deployment decision. Preview/sandbox cannot opt in.
  const available=enabled&&!config.sandboxInstance;
  r.get('/api/admin/external-costs/availability',['admin'],()=>({available}));
  if(!available)return;
  r.get('/api/admin/external-costs/scopes',['admin'],async(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_query');
    if(c.user.status!=='active'||!c.user.roles.includes('admin'))throw forbidden();
    return db.tx(async q=>{
      const actor=await q.one(`select id from users where id=$1 and status='active'
        and deleted_at is null and admin_preview_until is null and 'admin'=any(roles) for share`,[c.user.id]);
      if(!actor)throw forbidden();
      const scopes=await q.query<Scope>(`select s.accounting_key as "accountingKey",
        s.service_key as "serviceKey",s.currency from external_expense_scopes s
        join external_expense_read_grants g on g.scope_id=s.id and g.user_id=$1 and g.revoked_at is null
        where s.enabled order by s.accounting_key,s.currency,s.service_key limit 101`,[c.user.id]);
      if(scopes.length>100)return {status:'unknown',reason:'scope_limit',scopes:[]};
      return {status:'available',scopes};
    });
  });
  // Explicit selection is not evidence that all company scopes are included.
  // The SQL reader checks every requested scope against live grants again.
  r.post('/api/admin/external-costs/rollup',['admin'],(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_query');
    const {serviceKeys,...period}=parse(schema,c.body);
    return readExternalExpenseRollup(db,c.user,{...period,expectedServiceKeys:serviceKeys});
  });
  registerExternalCostAdminRoutes(r,db,new ExternalCostPgSource());
}
