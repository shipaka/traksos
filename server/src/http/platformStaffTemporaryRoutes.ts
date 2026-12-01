import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,parse,type Router,type AuthedCtx} from './router.ts';
import {config} from '../config.ts';
import {PlatformStaffTemporaryAccess} from '../services/platformStaffTemporaryAccess.ts';
const id=z.string().uuid();
const issue=z.object({scopeId:id,subjectId:id,requestKey:id,capability:z.literal('external_cost_alert_summary_read'),
  durationSeconds:z.number().int().min(60).max(2592000),reason:z.string().trim().min(10).max(500)}).strict();
const revoke=z.object({reason:z.string().trim().min(10).max(500)}).strict();
const paging=z.object({limit:z.coerce.number().int().min(1).max(100).default(50),after:id.optional()}).strict();
function page(q:URLSearchParams){
  const values:Record<string,string>=Object.create(null);
  q.forEach((v,k)=>{if(Object.prototype.hasOwnProperty.call(values,k))throw bad('invalid_query');values[k]=v;});
  return parse(paging,values);
}
function noQuery(c:AuthedCtx){if(c.query.toString())throw bad('invalid_query');}
export function registerPlatformStaffTemporaryRoutes(r:Router,db:Db,enabled:boolean){
  const available=enabled&&!config.sandboxInstance&&db.driver==='pg';
  r.get('/api/staff/temporary-access/availability',['admin','moderator'],()=>({available}));
  if(!available)return;
  const service=new PlatformStaffTemporaryAccess(db);
  r.get('/api/admin/staff-temporary/options',['admin'],(c:AuthedCtx)=>{noQuery(c);return service.issueOptions(c.user);});
  r.get('/api/admin/staff-temporary/issued',['admin'],(c:AuthedCtx)=>{
    const p=page(c.query);return service.listIssued(c.user,p.limit,p.after);
  });
  r.post('/api/admin/staff-temporary/issue',['admin'],(c:AuthedCtx)=>{
    noQuery(c);const b=parse(issue,c.body);
    return service.issue(c.user,b.scopeId,b.subjectId,b.requestKey,b.capability,b.durationSeconds,b.reason);
  });
  r.post('/api/admin/staff-temporary/:id/revoke',['admin'],(c:AuthedCtx)=>{
    noQuery(c);return service.revoke(c.user,parse(id,c.params.id),parse(revoke,c.body).reason);
  });
  r.get('/api/staff/temporary-access/mine',['moderator'],(c:AuthedCtx)=>{
    const p=page(c.query);return service.listMine(c.user,p.limit,p.after);
  });
  r.get('/api/staff/temporary-access/:id/summary',['moderator'],(c:AuthedCtx)=>{
    noQuery(c);return service.readAlertSummary(c.user,parse(id,c.params.id));
  });
}
