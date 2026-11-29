import type { Db } from '../db/index.ts';
import { bad, type Router, type AuthedCtx } from './router.ts';
import { listPaymentLedgerExceptions, paymentLedgerExceptionDetail } from '../services/paymentLedgerExceptionAdminRead.ts';

function limitOf(query:URLSearchParams){
  let count=0;
  query.forEach((value,key)=>{
    if(key!=='limit'||++count>1||!/^[1-9][0-9]{0,2}$/.test(value)||Number(value)>200)
      throw bad('invalid_query','Допустим только один параметр limit от 1 до 200');
  });
  return count?Number(query.get('limit')):100;
}

/** Historical internal reconciliation observations. Read only, no payment actions. */
export function registerPaymentLedgerExceptionRoutes(r:Router,db:Db){
  r.get('/api/admin/payment-ledger-exceptions',['admin'],(c:AuthedCtx)=>
    listPaymentLedgerExceptions(db,c.user,limitOf(c.query)));
  r.get('/api/admin/payment-ledger-exceptions/:paymentId',['admin'],(c:AuthedCtx)=>
    paymentLedgerExceptionDetail(db,c.user,c.params.paymentId,limitOf(c.query)));
}
