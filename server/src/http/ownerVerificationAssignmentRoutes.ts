import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,forbidden,parse,type Router,type AuthedCtx} from './router.ts';
import {readVerificationAssignment,setVerificationAssignment,readVerificationStaffQueue} from '../services/ownerVerificationAssignment.ts';
const path='/api/admin/owner-attention/verification/:subjectId/assignment';
const body=z.object({requestId:z.string().uuid(),submissionVersion:z.string().regex(/^[0-9a-f]{32}$/),
  expectedLastAssignmentId:z.string().regex(/^[1-9][0-9]{0,18}$/).nullable(),assigneeId:z.string().uuid().nullable()}).strict();
export function registerOwnerVerificationAssignmentRoutes(r:Router,db:Db,enabled=false){
  function gate(c:AuthedCtx){
    if(enabled!==true||db.driver!=='pg')throw forbidden('Назначения проверки не подключены');
    if(c.query.toString())throw bad('invalid_query','Параметры запроса не поддерживаются');
  }
  r.get(path,['admin'],(c:AuthedCtx)=>{gate(c);return readVerificationAssignment(db,c.user,c.params.subjectId);});
  r.post(path,['admin'],(c:AuthedCtx)=>{gate(c);return setVerificationAssignment(db,c.user,c.params.subjectId,parse(body,c.body));});
  r.get('/api/admin/owner-attention/verification/unassigned',['admin'],(c:AuthedCtx)=>{gate(c);return readVerificationStaffQueue(db,c.user,'admin_queue');});
  r.get('/api/mod/owner-attention/verification/mine',['admin','moderator'],(c:AuthedCtx)=>{gate(c);return readVerificationStaffQueue(db,c.user);});
}
