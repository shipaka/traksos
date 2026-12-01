import { z } from 'zod';
import { parse, type Router, type AuthedCtx } from './router.ts';
import type { TechbaseEcuIndexAdmin } from '../services/techbaseEcuIndexAdmin.ts';
const id=z.string().uuid();
const expectedGeneration=z.number().int().min(0).max(2147483646);
const reason=z.string().trim().min(10).max(500);
const rows=z.array(z.unknown()).min(1).max(1000);
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const preview=z.object({rows}).strict();
const submit=z.object({requestId:id,rows,expectedDigest:digest}).strict();
const publish=z.object({id,digest:z.string().regex(/^[a-f0-9]{64}$/),expectedGeneration,reason}).strict();
const revoke=z.object({id,expectedGeneration,reason}).strict();
/** Mounted only by explicit server schema attestation; default off. */
export function registerTechbaseEcuAdminRoutes(r:Router,service:TechbaseEcuIndexAdmin,options:{independentReview?:boolean}={}){
  r.get('/api/admin/techbase/ecu-index',['admin'],(c:AuthedCtx)=>{
    const offset=parse(z.coerce.number().int().min(0).max(10000),c.query.get('offset')??'0');
    return service.list(c.user,offset);
  });
  r.get('/api/admin/techbase/ecu-index/:id',['admin'],(c:AuthedCtx)=>service.detail(c.user,parse(id,c.params.id)));
  r.post('/api/admin/techbase/ecu-index/preview',['admin'],(c:AuthedCtx)=>service.preview(c.user,parse(preview,c.body).rows));
  r.post('/api/admin/techbase/ecu-index',['admin'],(c:AuthedCtx)=>{
    const b=parse(submit,c.body);return service.submit(c.user,b.requestId,b.rows,b.expectedDigest);
  });
  if(!options.independentReview) r.post('/api/admin/techbase/ecu-index/publish',['admin'],(c:AuthedCtx)=>service.publish(c.user,parse(publish,c.body)));
  r.post('/api/admin/techbase/ecu-index/revoke',['admin'],(c:AuthedCtx)=>service.revoke(c.user,parse(revoke,c.body)));
}
