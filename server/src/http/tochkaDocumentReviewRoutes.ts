import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,forbidden,parse,type Router,type AuthedCtx} from './router.ts';
import {readTochkaDocumentReview} from '../services/tochkaDocumentReview.ts';

import {invoiceReviewDecisions,readTochkaDecisionHistory,recordTochkaDecision} from '../services/tochkaDocumentDecision.ts';

const path='/api/admin/tochka-document-review';
const decisionBody=z.object({requestId:z.string().uuid(),evidenceVersion:z.string().regex(/^[0-9a-f]{64}$/),
  expectedLastDecisionId:z.string().regex(/^[1-9][0-9]{0,18}$/).nullable(),decision:z.enum(invoiceReviewDecisions)}).strict();
function listLimit(query:URLSearchParams){
  let count=0;
  query.forEach((value,key)=>{
    if(key!=='limit'||++count>1||!/^[1-9][0-9]{0,2}$/.test(value)||Number(value)>200)
      throw bad('invalid_query','Допустим один параметр limit от 1 до 200');
  });
  return count?Number(query.get('limit')):100;
}

/** Disabled unless deliberately injected by server composition; no provider
 * credential/config dependency and no bank/financial mutation route. */
export function registerTochkaDocumentReviewRoutes(r:Router,db:Db,enabled=false){
  const active=enabled===true&&db.driver==='pg';
  r.get(path+'/capability',['admin'],async(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_query','Параметры запроса не поддерживаются');
    if(c.user.status!=='active'||!c.user.roles.includes('admin'))throw forbidden();
    if(!active)return {enabled:false};
    return db.tx(async q=>{
      const live=await q.one(
        "select id from users where id=$1 and status='active' and deleted_at is null"+
        " and 'admin'=any(roles) and (admin_preview_until is null or admin_preview_until>now()) for share",[c.user.id]);
      if(!live)throw forbidden();
      return {enabled:true};
    });
  });
  r.get(path,['admin'],(c:AuthedCtx)=>{
    if(!active)throw forbidden('Проверка счетов не подключена');
    return readTochkaDocumentReview(db,c.user,listLimit(c.query));
  });
  r.get(path+'/:paymentId/history',['admin'],(c:AuthedCtx)=>{
    if(!active)throw forbidden('Проверка счетов не подключена');
    const limit=c.query.toString()?listLimit(c.query):50;
    return readTochkaDecisionHistory(db,c.user,c.params.paymentId,limit);
  });
  r.post(path+'/:paymentId/decision',['admin'],(c:AuthedCtx)=>{
    if(!active)throw forbidden('Проверка счетов не подключена');
    if(c.query.toString())throw bad('invalid_query','Параметры запроса не поддерживаются');
    return recordTochkaDecision(db,c.user,c.params.paymentId,parse(decisionBody,c.body));
  });
}
