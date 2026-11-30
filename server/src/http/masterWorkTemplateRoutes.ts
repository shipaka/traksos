import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {MasterWorkTemplates} from '../services/masterWorkTemplates.ts';
import {bad,forbidden,parse,type AuthedCtx,type Router} from './router.ts';

const roles=['master'];
const path='/api/master/work-templates';
const templateId=z.string().uuid();
const revision=z.number().int().min(1).max(2147483646);
const draft=z.object({
  title:z.string().trim().min(2).max(80),
  unit:z.string().trim().min(1).max(24),
  quantityMilli:z.number().int().min(1).max(1000000),
  referenceUnitPriceKopecks:z.number().int().min(0).max(100000000).nullable().optional(),
}).strict();
const createBody=z.object({templateId,draft}).strict();
const reviseBody=z.object({expectedRevision:revision,draft}).strict();
const archiveBody=z.object({expectedRevision:revision}).strict();

function actor(c:AuthedCtx){
  if(!c.user||c.user.status!=='active'||!c.user.roles.includes('master'))throw forbidden();
  return c.user;
}
function noQuery(c:AuthedCtx){if(c.query.size!==0)throw bad('template_invalid_query');}
function historyCursor(q:URLSearchParams){
  if(q.size===0)return undefined;
  if(q.size!==1||!q.has('beforeRevision'))throw bad('template_invalid_query');
  const s=q.get('beforeRevision')!;
  if(!/^[1-9][0-9]{0,9}$/.test(s))throw bad('template_invalid_query');
  return parse(revision,Number(s));
}

/** Optional registration only: draft library is deliberately separate from
 * orders and tariffs. Session identity and live service ACL are authoritative. */
export function registerMasterWorkTemplateRoutes(router:Router,db:Db){
  const templates=new MasterWorkTemplates(db);
  router.get(path,roles,(c:AuthedCtx)=>{
    const a=actor(c);noQuery(c);return templates.list(a);
  });
  router.get(path+'/archive',roles,(c:AuthedCtx)=>{
    const a=actor(c);
    if(c.query.size===0)return templates.archived(a);
    if(c.query.size!==1||!c.query.has('afterTemplateId'))throw bad('template_invalid_query');
    return templates.archived(a,parse(templateId,c.query.get('afterTemplateId')));
  });
  router.get(path+'/:templateId/history',roles,(c:AuthedCtx)=>{
    const a=actor(c);return templates.history(a,parse(templateId,c.params.templateId),historyCursor(c.query));
  });
  router.post(path,roles,(c:AuthedCtx)=>{
    const a=actor(c);noQuery(c);
    const b=parse(createBody,c.body);return templates.create(a,b.templateId,b.draft);
  });
  router.put(path+'/:templateId',roles,(c:AuthedCtx)=>{
    const a=actor(c);noQuery(c);
    const b=parse(reviseBody,c.body);return templates.revise(a,parse(templateId,c.params.templateId),b.expectedRevision,b.draft);
  });
  router.post(path+'/:templateId/archive',roles,(c:AuthedCtx)=>{
    const a=actor(c);noQuery(c);
    const b=parse(archiveBody,c.body);return templates.archive(a,parse(templateId,c.params.templateId),b.expectedRevision);
  });
}
