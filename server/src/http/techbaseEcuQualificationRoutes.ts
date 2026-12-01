import { z } from 'zod';
import { forbidden,parse,type Router,type AuthedCtx } from './router.ts';
import type { TechbaseEcuQualifications } from '../services/techbaseEcuQualifications.ts';
const id=z.string().uuid();
const expectedRevision=z.number().int().min(0).max(2147483646);
const reason=z.string().trim().min(10).max(500);
const grant=z.object({reviewerId:id,expectedRevision,evidenceId:z.string().regex(/^[A-Za-z0-9._:/-]{1,120}$/),
  validUntil:z.string().datetime(),reason}).strict();
const revoke=z.object({reviewerId:id,expectedRevision,reason}).strict();
function bearer(c:AuthedCtx){
  const h=c.headers.authorization;
  if(typeof h!=='string'||!h.startsWith('Bearer ')||h.length<=7)throw forbidden();
  return h.slice(7);
}
export function registerTechbaseEcuQualificationRoutes(r:Router,s:TechbaseEcuQualifications){
  r.get('/api/admin/techbase/ecu-qualification/:id',['admin'],(c:AuthedCtx)=>s.status(c.user,bearer(c),parse(id,c.params.id)));
  r.post('/api/admin/techbase/ecu-qualification/grant',['admin'],(c:AuthedCtx)=>s.grant(c.user,bearer(c),parse(grant,c.body)));
  r.post('/api/admin/techbase/ecu-qualification/revoke',['admin'],(c:AuthedCtx)=>s.revoke(c.user,bearer(c),parse(revoke,c.body)));
}
