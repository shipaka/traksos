import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { bad, parse, type Router, type AuthedCtx } from './router.ts';
import { listPaymentLedgerExceptions, paymentLedgerExceptionDetail } from '../services/paymentLedgerExceptionAdminRead.ts';

import { startAdminLedgerScan, advanceAdminLedgerScan, readAdminLedgerScan, listAdminLedgerScans } from '../services/paymentLedgerScanAdmin.ts';

function noQuery(query:URLSearchParams){
  if(query.toString()!=='')throw bad('invalid_query','Параметры запроса не поддерживаются');
}
const startBody=z.object({
  runId:z.string().uuid(),fromDate:z.string(),untilDate:z.string(),batchSize:z.number().int().min(1).max(100),
}).strict();
const advanceBody=z.object({expectedPageVersion:z.number().int().min(0).max(2147483646)}).strict();

function limitOf(query:URLSearchParams){
  let count=0;
  query.forEach((value,key)=>{
    if(key!=='limit'||++count>1||!/^[1-9][0-9]{0,2}$/.test(value)||Number(value)>200)
      throw bad('invalid_query','Допустим только один параметр limit от 1 до 200');
  });
  return count?Number(query.get('limit')):100;
}

/** Internal reconciliation review and bounded scan control. No payment actions. */
export function registerPaymentLedgerExceptionRoutes(r:Router,db:Db){
  // These operations change internal review evidence only, never payment state.
  r.get('/api/admin/payment-ledger-scans',['admin'],(c:AuthedCtx)=>{
    const seen=new Set<string>();
    c.query.forEach((_value,key)=>{
      if(!['state','limit','beforeRunId'].includes(key)||seen.has(key))
        throw bad('invalid_query','Недопустимый или повторный параметр');
      seen.add(key);
    });
    const filter=parse(z.enum(['all','pending','running','exhausted']),c.query.get('state')??'all');
    const raw=c.query.get('limit');
    if(raw!==null&&(!/^[1-9][0-9]{0,2}$/.test(raw)||Number(raw)>100))
      throw bad('invalid_scan_limit','Размер страницы от 1 до 100');
    const before=c.query.get('beforeRunId');
    return listAdminLedgerScans(db,c.user,filter,raw===null?50:Number(raw),before);
  });
  r.post('/api/admin/payment-ledger-scans',['admin'],(c:AuthedCtx)=>{
    noQuery(c.query);
    const {runId,...input}=parse(startBody,c.body);
    return startAdminLedgerScan(db,c.user,runId,input);
  });
  r.get('/api/admin/payment-ledger-scans/:runId',['admin'],(c:AuthedCtx)=>{
    noQuery(c.query);
    return readAdminLedgerScan(db,c.user,c.params.runId);
  });
  r.post('/api/admin/payment-ledger-scans/:runId/advance',['admin'],(c:AuthedCtx)=>{
    noQuery(c.query);
    const input=parse(advanceBody,c.body);
    return advanceAdminLedgerScan(db,c.user,c.params.runId,input.expectedPageVersion);
  });
  r.get('/api/admin/payment-ledger-exceptions',['admin'],(c:AuthedCtx)=>
    listPaymentLedgerExceptions(db,c.user,limitOf(c.query)));
  r.get('/api/admin/payment-ledger-exceptions/:paymentId',['admin'],(c:AuthedCtx)=>
    paymentLedgerExceptionDetail(db,c.user,c.params.paymentId,limitOf(c.query)));
}
