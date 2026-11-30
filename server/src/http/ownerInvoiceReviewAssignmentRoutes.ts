import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,forbidden,parse,type Router,type AuthedCtx} from './router.ts';
import {readInvoiceReviewAssignment,setInvoiceReviewAssignment,readInvoiceReviewAssignmentQueue} from '../services/ownerInvoiceReviewAssignment.ts';
const base='/api/admin/owner-attention/invoice-review';
const body=z.object({requestId:z.string().uuid(),evidenceVersion:z.string().regex(/^[0-9a-f]{64}$/),
  expectedLastAssignmentId:z.string().regex(/^[1-9][0-9]{0,18}$/).nullable(),assigneeId:z.string().uuid().nullable()}).strict();
export function registerOwnerInvoiceReviewAssignmentRoutes(r:Router,db:Db,enabled=false){
  function gate(c:AuthedCtx){
    if(enabled!==true||db.driver!=='pg')throw forbidden('Назначения проверки счетов не подключены');
    if(c.query.toString())throw bad('invalid_query','Параметры запроса не поддерживаются');
  }
  r.get(base+'/:paymentId/assignment',['admin'],(c:AuthedCtx)=>{gate(c);return readInvoiceReviewAssignment(db,c.user,c.params.paymentId);});
  r.post(base+'/:paymentId/assignment',['admin'],(c:AuthedCtx)=>{gate(c);return setInvoiceReviewAssignment(db,c.user,c.params.paymentId,parse(body,c.body));});
  r.get(base+'/mine',['admin'],(c:AuthedCtx)=>{gate(c);return readInvoiceReviewAssignmentQueue(db,c.user);});
  r.get(base+'/unassigned',['admin'],(c:AuthedCtx)=>{gate(c);return readInvoiceReviewAssignmentQueue(db,c.user,'admin_queue');});
}
