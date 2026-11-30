import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,forbidden,parse,type Router,type AuthedCtx} from './router.ts';
import {readDisputeAssignment,setDisputeAssignment} from '../services/ownerDisputeAssignment.ts';

import {listDisputeAssignees,readDisputeStaffQueue} from '../services/ownerDisputeStaffQueue.ts';
import {readDisputeSla} from '../services/ownerDisputeSlaRead.ts';
import {validateDisputeSlaPolicy,type DisputeSlaPolicy} from '../domain/ownerDisputeSla.ts';
export type OwnerDisputeStaffPolicy={enabled:boolean;sla?:DisputeSlaPolicy};

const path='/api/admin/owner-attention/disputes/:caseId/assignment';
const body=z.object({requestId:z.string().uuid(),generation:z.string().regex(/^(0|[1-9][0-9]{0,18})$/),
  expectedLastAssignmentId:z.string().regex(/^[1-9][0-9]{0,18}$/).nullable(),assigneeId:z.string().uuid().nullable()}).strict();
/** Independent, explicitly enabled application capability. No HTTP policy input. */
export function registerOwnerDisputeAssignmentRoutes(r:Router,db:Db,enabled=false,sla?:DisputeSlaPolicy){
  if(enabled===true&&sla)validateDisputeSlaPolicy(sla);
  function gate(c:AuthedCtx){
    if(enabled!==true||db.driver!=='pg')throw forbidden('Назначение ответственных не подключено');
    if(c.query.toString())throw bad('invalid_query','Параметры запроса не поддерживаются');
  }
  r.get('/api/mod/owner-attention/disputes/capability',['admin','moderator'],async(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_query','Параметры запроса не поддерживаются');
    const actor=c.user;
    if(actor.status!=='active'||!actor.roles.some(role=>role==='admin'||role==='moderator'))throw forbidden();
    if(enabled!==true||db.driver!=='pg')return {enabled:false};
    return db.tx(async q=>{
      const live=await q.one<{admin:boolean;moderator:boolean}>("select 'admin'=any(roles) as admin,'moderator'=any(roles) as moderator from users where id=$1 and status='active' and deleted_at is null and admin_preview_until is null for share",[actor.id]);
      const admin=live?.admin===true&&actor.roles.includes('admin');
      if(!admin&&!(live?.moderator===true&&actor.roles.includes('moderator')))throw forbidden();
      return {enabled:true,admin,sla:admin&&sla!==undefined};
    });
  });
  r.get('/api/admin/owner-attention/disputes/sla',['admin'],(c:AuthedCtx)=>{
    gate(c);return readDisputeSla(db,c.user,sla);
  });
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
