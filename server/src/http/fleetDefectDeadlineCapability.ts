import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,forbidden,type Router,type AuthedCtx} from './router.ts';
import {bindDefectDeadlineSession} from '../services/fleetDefectDeadlineSession.ts';
import type {FleetDefectDeadlineAuthority} from '../services/fleetDefectDeadlineAuthority.ts';
const id=z.string().uuid().regex(/^[a-f0-9-]+$/);
const schema=z.object({organizationId:id,membershipId:id,audience:z.enum(['owner','mechanic'])}).strict();
// A capability is a UI hint, not a bearer grant. Every report separately
// checks live scope and permissions; do not expose the proof or session hash.
export function registerFleetDefectDeadlineCapability(router:Router,db:Db,authority:FleetDefectDeadlineAuthority){
  router.get('/api/fleet/organizations/:organizationId/defect-deadline-capability',true,async(c:AuthedCtx)=>{
    const allowed=new Set(['audience','membershipId']);let unexpected=false;
    c.query.forEach((_v,k)=>{if(!allowed.has(k))unexpected=true;});
    const a=c.query.getAll('audience'),m=c.query.getAll('membershipId');
    const p=schema.safeParse({organizationId:c.params.organizationId,audience:a[0],membershipId:m[0]});
    if(unexpected||a.length!==1||m.length!==1||!p.success)throw bad('invalid_defect_deadline_capability');
    const req=p.data,actor=bindDefectDeadlineSession(c.user,c.headers?.authorization);
    const scope={organizationId:req.organizationId,audience:req.audience};
    const read=()=>db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      const {cohort,proof}=await authority.authorized(q,actor,scope);
      if(cohort.membershipId!==req.membershipId)throw forbidden();
      return proof.scopeStamp;
    });
    const first=await read(),last=await read();
    if(first!==last)throw forbidden();
    return {enabled:true,...req};
  });
}
