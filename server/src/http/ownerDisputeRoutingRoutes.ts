import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,forbidden,parse,type Router,type AuthedCtx} from './router.ts';
import {config} from '../config.ts';
import {validateStaffRoster,type StaffRoster} from '../domain/ownerDisputeStaffLoad.ts';
import {autoAssignDispute,handoffDisputeShift,readDisputeRoutingState} from '../services/ownerDisputeAssignment.ts';
import {readDisputeStaffLoad} from '../services/ownerDisputeStaffLoadRead.ts';

export type OwnerDisputeRoutingPolicy={enabled:boolean;firstAssignment:boolean;shiftHandoff:boolean;roster:StaffRoster};
const base='/api/admin/owner-attention/disputes';
const generation=z.string().regex(/^(0|[1-9][0-9]{0,18})$/);
const body=z.discriminatedUnion('action',[
  z.object({action:z.literal('first'),generation}).strict(),
  z.object({action:z.literal('handoff'),generation,expectedLastAssignmentId:z.string().regex(/^[1-9][0-9]{0,18}$/)}).strict()
]);
function noQuery(c:AuthedCtx){if(c.query.toString())throw bad('invalid_query');}
export function registerOwnerDisputeRouting(r:Router,db:Db,policy?:OwnerDisputeRoutingPolicy){
  const enabled=policy?.enabled===true&&db.driver==='pg'&&!config.sandboxInstance;
  const p=enabled&&policy?structuredClone(policy):null;
  if(p)validateStaffRoster(p.roster);
  r.get(base+'/routing/capability',['admin'],(c:AuthedCtx)=>{
    noQuery(c);return {enabled:!!p&&(p.firstAssignment===true||p.shiftHandoff===true)};
  });
  if(!p||(!p.firstAssignment&&!p.shiftHandoff))return;
  const current={enabled:true,roster:p.roster,protectedStaff:true};
  r.get(base+'/routing/load',['admin'],(c:AuthedCtx)=>{
    noQuery(c);return readDisputeStaffLoad(db,c.user,p.roster,true);
  });
  r.get(base+'/:caseId/routing',['admin'],async(c:AuthedCtx)=>{
    noQuery(c);
    const state=await readDisputeRoutingState(db,c.user,parse(z.string().uuid(),c.params.caseId));
    return {...state,action:state.action==='first'&&p.firstAssignment!==true||state.action==='handoff'&&p.shiftHandoff!==true?'none':state.action};
  });
  r.post(base+'/:caseId/routing',['admin'],async(c:AuthedCtx)=>{
    noQuery(c);const id=parse(z.string().uuid(),c.params.caseId),command=parse(body,c.body);
    // Caller cannot choose assignee, capacity, shift, override or roster.
    // Every write goes through the existing serialized canonical writers.
    if(command.action==='first'){
      if(p.firstAssignment!==true)throw forbidden();
      return autoAssignDispute(db,c.user,id,current,command.generation);
    }
    if(p.shiftHandoff!==true)throw forbidden();
    return handoffDisputeShift(db,c.user,id,{generation:command.generation,expectedLastAssignmentId:command.expectedLastAssignmentId},current);
  });
}
