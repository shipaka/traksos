import { z } from 'zod';
import { parse,forbidden,type Router,type AuthedCtx } from './router.ts';
import type { TechbaseEcuIndexAdmin } from '../services/techbaseEcuIndexAdmin.ts';
const id=z.string().uuid();
const expectedGeneration=z.number().int().min(0).max(2147483646);
const reason=z.string().trim().min(10).max(500);
const rows=z.array(z.unknown()).min(1).max(1000);
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const preview=z.object({rows}).strict();
const submit=z.object({requestId:id,rows,expectedDigest:digest}).strict();
const revoke=z.object({id,expectedGeneration,reason}).strict();
function bearer(c:AuthedCtx){
  const h=c.headers.authorization;
  if(typeof h!=='string'||!h.startsWith('Bearer ')||h.length<=7)throw forbidden();
  return h.slice(7);
}
/** Only immutable draft management and emergency revocation. Publication
 * belongs exclusively to the independent-review registrar. */
export function registerTechbaseEcuAdminRoutes(r:Router,service:TechbaseEcuIndexAdmin){
  r.get('/api/admin/techbase/ecu-index',['admin'],(c:AuthedCtx)=>{
    const offset=parse(z.coerce.number().int().min(0).max(10000),c.query.get('offset')??'0');
    return service.list(c.user,bearer(c),offset);
  });
  r.get('/api/admin/techbase/ecu-index/:id',['admin'],(c:AuthedCtx)=>service.detail(c.user,bearer(c),parse(id,c.params.id)));
  r.post('/api/admin/techbase/ecu-index/preview',['admin'],(c:AuthedCtx)=>service.preview(c.user,bearer(c),parse(preview,c.body).rows));
  r.post('/api/admin/techbase/ecu-index',['admin'],(c:AuthedCtx)=>{
    const b=parse(submit,c.body);return service.submit(c.user,bearer(c),b.requestId,b.rows,b.expectedDigest);
  });
  r.post('/api/admin/techbase/ecu-index/revoke',['admin'],(c:AuthedCtx)=>service.revoke(c.user,bearer(c),parse(revoke,c.body)));
}
