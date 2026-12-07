import type {Db} from '../db/index.ts';
import {bad,notFound,type Router,type AuthedCtx} from './router.ts';
import {SupportDiagnosticAttachment} from '../services/supportDiagnosticAttachment.ts';

const ticketIdPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function ticketId(c:AuthedCtx){
  if(c.query.toString()!=='')throw bad('invalid_support_diagnostic_query');
  if(!ticketIdPattern.test(c.params.id))throw notFound();
  return c.params.id;
}

/** Optional authenticated access to an existing ticket's diagnostic attachment.
 * Keep raw input out of generic schema errors; service returns fixed error codes.
 * The application's existing JSON responder supplies no-store. */
export function registerSupportDiagnosticRoutes(r:Router,db:Db){
  if(db.driver!=='pg')return;
  const service=new SupportDiagnosticAttachment(db);
  r.get('/api/support/:id/diagnostic',true,(c:AuthedCtx)=>service.read(c.user,ticketId(c)));
  r.post('/api/support/:id/diagnostic',true,(c:AuthedCtx)=>service.attach(c.user,ticketId(c),c.body));
}
