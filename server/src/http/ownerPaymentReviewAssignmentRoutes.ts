import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,forbidden,parse,type Router,type AuthedCtx} from './router.ts';
import {readPaymentReviewAssignment,setPaymentReviewAssignment,readPaymentReviewQueue} from '../services/ownerPaymentReviewAssignment.ts';
const base='/api/admin/owner-attention/payment-review';
const body=z.object({requestId:z.string().uuid(),sourceVersion:z.string().regex(/^[0-9a-f]{32}$/),
  expectedLastAssignmentId:z.string().regex(/^[1-9][0-9]{0,18}$/).nullable(),assigneeId:z.string().uuid().nullable()}).strict();
export function registerOwnerPaymentReviewAssignmentRoutes(r:Router,db:Db,enabled=false){
  function gate(c:AuthedCtx){
    if(enabled!==true||db.driver!=='pg')throw forbidden('Назначения финансовых проверок не подключены');
    if(c.query.toString())throw bad('invalid_query','Параметры запроса не поддерживаются');
  }
  r.get(base+'/:caseId/assignment',['admin'],(c:AuthedCtx)=>{gate(c);return readPaymentReviewAssignment(db,c.user,c.params.caseId);});
  r.post(base+'/:caseId/assignment',['admin'],(c:AuthedCtx)=>{gate(c);return setPaymentReviewAssignment(db,c.user,c.params.caseId,parse(body,c.body));});
  r.get(base+'/mine',['admin'],(c:AuthedCtx)=>{gate(c);return readPaymentReviewQueue(db,c.user);});
  r.get(base+'/unassigned',['admin'],(c:AuthedCtx)=>{gate(c);return readPaymentReviewQueue(db,c.user,'admin_queue');});
}
