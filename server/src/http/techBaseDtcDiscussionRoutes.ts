import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,parse,type Router,type AuthedCtx} from './router.ts';
import {DtcDiscussionService,discussionReportReasons} from '../services/techBaseDtcDiscussion.ts';

const scope=z.object({
  audience:z.enum(['driver','master']),code:z.string().min(1).max(120),recordId:z.string().min(1).max(600),
  revision:z.string().regex(/^[a-f0-9]{64}$/),associationId:z.string().min(1).max(150),
  vehicle:z.object({kind:z.enum(['truck','trailer','component']),make:z.string().min(1).max(120),
    model:z.string().min(1).max(120),year:z.number().int().min(1900).max(2100),variant:z.string().min(1).max(120),
    system:z.string().min(1).max(120).optional(),generation:z.string().min(1).max(120).optional()}).strict(),
}).strict();
const request=z.object({scope}).strict();
const base='/api/techbase/dtc-discussion';
const staff=['admin','moderator'];
const noQuery=(c:AuthedCtx)=>{if(c.query.toString())throw bad('discussion_invalid_query');};

export function registerTechBaseDtcDiscussionRoutes(router:Router,db:Db){
  const discussions=new DtcDiscussionService(db);
  router.post(base+'/read',true,(c:AuthedCtx)=>{
    noQuery(c);
    return discussions.approved(c.user,parse(request,c.body).scope);
  });
  router.post(base+'/submit',['master','service'],(c:AuthedCtx)=>{
    noQuery(c);
    const v=parse(request.extend({body:z.string().max(4000),requestId:z.string().uuid()}),c.body);
    return discussions.submit(c.user,v.scope,v.body,v.requestId);
  });
  router.post(base+'/:id/report',true,(c:AuthedCtx)=>{
    noQuery(c);
    const v=parse(request.extend({reason:z.enum(discussionReportReasons)}),c.body);
    return discussions.report(c.user,v.scope,c.params.id,v.reason);
  });
  router.post(base+'/moderation',staff,(c:AuthedCtx)=>{
    noQuery(c);
    return discussions.moderationQueue(c.user,parse(request,c.body).scope);
  });
  router.post(base+'/moderation/:id/decision',staff,(c:AuthedCtx)=>{
    noQuery(c);
    const v=parse(request.extend({decision:z.enum(['approved','rejected','hidden']),note:z.string().min(10).max(300)}),c.body);
    return discussions.review(c.user,v.scope,c.params.id,v.decision,v.note);
  });
}
