import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,forbidden,parse,type Router,type AuthedCtx} from './router.ts';
import {readDisputeAssignment,setDisputeAssignment} from '../services/ownerDisputeAssignment.ts';

import {listDisputeAssignees,readDisputeStaffQueue} from '../services/ownerDisputeStaffQueue.ts';

const path='/api/admin/owner-attention/disputes/:caseId/assignment';
const body=z.object({requestId:z.string().uuid(),generation:z.string().regex(/^(0|[1-9][0-9]{0,18})$/),
  expectedLastAssignmentId:z.string().regex(/^[1-9][0-9]{0,18}$/).nullable(),assigneeId:z.string().uuid().nullable()}).strict();
/** Separate default-off registrar; deliberately not mounted in this stage. */
export function registerOwnerDisputeAssignmentRoutes(r:Router,db:Db,enabled=false){
  function gate(c:AuthedCtx){
    if(enabled!==true||db.driver!=='pg')throw forbidden('Назначение ответственных не подключено');
    if(c.query.toString())throw bad('invalid_query','Параметры запроса не поддерживаются');
  }
  r.get('/api/admin/owner-attention/disputes/assignees',['admin'],(c:AuthedCtx)=>{
    gate(c);return listDisputeAssignees(db,c.user);
  });
  r.get('/api/admin/owner-attention/disputes/unassigned',['admin'],(c:AuthedCtx)=>{
    gate(c);return readDisputeStaffQueue(db,c.user,'admin_queue');
  });
  r.get('/api/mod/owner-attention/disputes/mine',['admin','moderator'],(c:AuthedCtx)=>{
    gate(c);return readDisputeStaffQueue(db,c.user);
  });
  r.get(path,['admin'],(c:AuthedCtx)=>{
    gate(c);return readDisputeAssignment(db,c.user,c.params.caseId);
  });
  r.post(path,['admin'],(c:AuthedCtx)=>{
    gate(c);return setDisputeAssignment(db,c.user,c.params.caseId,parse(body,c.body));
  });
}
