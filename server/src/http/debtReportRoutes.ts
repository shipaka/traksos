import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,parse,type Router,type AuthedCtx} from './router.ts';
import {config} from '../config.ts';
import {readDebtReport,type CanonicalDebtReportSource} from '../services/debtReportRead.ts';

const request=z.object({accountingKey:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/),
  currency:z.string().regex(/^[A-Z]{3}$/),asOfDay:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  liquidity:z.object({horizonDays:z.number().int().min(1).max(366),
    reserveMinor:z.string().regex(/^(0|[1-9][0-9]{0,29})$/)}).strict().optional()}).strict();

export function registerDebtReportRoutes(r:Router,db:Db,source:CanonicalDebtReportSource|undefined,
  enabled:boolean,now?:()=>Date){
  const available=!!source&&enabled&&!config.sandboxInstance;
  r.get('/api/admin/finance/debt/availability',['admin'],()=>({available}));
  // No data endpoint without both an explicit activation decision AND an
  // independently authorized real source injected by the server composition.
  if(!available||!source)return;
  r.post('/api/admin/finance/debt/report',['admin'],(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_query');
    return readDebtReport(db,source,c.user,parse(request,c.body),now);
  });
}
