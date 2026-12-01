import { z } from 'zod';
import { forbidden,parse,type Router,type AuthedCtx } from './router.ts';
import type { TechbaseEcuIndependentReview } from '../services/techbaseEcuIndependentReview.ts';
const id=z.string().uuid(),digest=z.string().regex(/^[a-f0-9]{64}$/),revision=z.number().int().min(0).max(2147483646);
const reason=z.string().trim().min(10).max(500);
const assign=z.object({snapshotId:id,digest,reviewerId:id,expectedGeneration:revision,reason}).strict();
const decision=z.object({id,digest,expectedRevision:revision,approve:z.boolean(),reason}).strict();
const withdraw=z.object({id,expectedRevision:revision,reason}).strict();
const publish=z.object({id,digest,expectedGeneration:revision,reason}).strict();
function bearer(c:AuthedCtx){
  const value=c.headers.authorization;
  if(typeof value!=='string'||!value.startsWith('Bearer ')||value.length<=7)throw forbidden();
  return value.slice(7);
}
/** Candidate only. Publish endpoint replaces, never coexists with old
 * two-admin publication route. No new role or general admin access. */
export function registerTechbaseEcuIndependentReviewRoutes(r:Router,s:TechbaseEcuIndependentReview){
  r.get('/api/techbase/ecu-review/capability',true,async(c:AuthedCtx)=>({enabled:await s.available(c.user,bearer(c))}));
  r.get('/api/admin/techbase/ecu-review/status/:id',['admin'],(c:AuthedCtx)=>s.adminStatus(c.user,bearer(c),parse(id,c.params.id)));
  r.post('/api/admin/techbase/ecu-review/assign',['admin'],(c:AuthedCtx)=>s.assign(c.user,bearer(c),parse(assign,c.body)));
  r.get('/api/techbase/ecu-review/queue',true,(c:AuthedCtx)=>s.queue(c.user,bearer(c),
    parse(z.coerce.number().int().min(0).max(10000),c.query.get('offset')??'0')));
  r.get('/api/techbase/ecu-review/task/:id',true,(c:AuthedCtx)=>s.detail(c.user,bearer(c),parse(id,c.params.id)));
  r.post('/api/techbase/ecu-review/decide',true,(c:AuthedCtx)=>s.decide(c.user,bearer(c),parse(decision,c.body)));
  r.post('/api/techbase/ecu-review/withdraw',true,(c:AuthedCtx)=>s.withdraw(c.user,bearer(c),parse(withdraw,c.body)));
  r.post('/api/admin/techbase/ecu-index/publish',['admin'],(c:AuthedCtx)=>s.publish(c.user,bearer(c),parse(publish,c.body)));
}
