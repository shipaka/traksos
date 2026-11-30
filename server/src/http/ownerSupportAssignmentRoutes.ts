import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,forbidden,parse,type Router,type AuthedCtx} from './router.ts';
import {readSupportAssignment,setSupportAssignment,readSupportStaffQueue} from '../services/ownerSupportAssignment.ts';

const path='/api/admin/owner-attention/support/:ticketId/assignment';
const body=z.object({requestId:z.string().uuid(),expectedAssigneeId:z.string().uuid().nullable(),
  expectedLastAssignmentId:z.string().regex(/^[1-9][0-9]{0,18}$/).nullable(),assigneeId:z.string().uuid().nullable()}).strict();
/** Separate default-off registrar, intentionally unmounted. */
export function registerOwnerSupportAssignmentRoutes(r:Router,db:Db,enabled=false){
  function gate(c:AuthedCtx){
    if(enabled!==true||db.driver!=='pg')throw forbidden('Назначения поддержки не подключены');
    if(c.query.toString())throw bad('invalid_query','Параметры запроса не поддерживаются');
  }
  r.get(path,['admin'],(c:AuthedCtx)=>{gate(c);return readSupportAssignment(db,c.user,c.params.ticketId);});
  r.post(path,['admin'],(c:AuthedCtx)=>{gate(c);return setSupportAssignment(db,c.user,c.params.ticketId,parse(body,c.body));});
  r.get('/api/admin/owner-attention/support/unassigned',['admin'],(c:AuthedCtx)=>{gate(c);return readSupportStaffQueue(db,c.user,'admin_queue');});
  r.get('/api/mod/owner-attention/support/mine',['admin','moderator'],(c:AuthedCtx)=>{gate(c);return readSupportStaffQueue(db,c.user);});
}
