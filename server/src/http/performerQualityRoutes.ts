import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,forbidden,parse,type AuthedCtx,type Router} from './router.ts';
import {PerformerQualityIntake} from '../services/performerQualityIntake.ts';
import {PerformerQualityReview} from '../services/performerQualityReview.ts';
import {PerformerQualityAppeal} from '../services/performerQualityAppeal.ts';
import {PerformerQualityOwnDetail} from '../services/performerQualityOwnDetail.ts';
import {PerformerQualityAppealQueue} from '../services/performerQualityAppealQueue.ts';

const id=z.string().uuid();
const revision=z.number().int().min(1).max(2147483646);
const reason=z.string().trim().min(10).max(1000);
const intakeBody=z.object({sources:z.array(z.object({kind:z.enum(['dispute','warranty']),id}).strict()).min(1).max(20),
  occurredAtMs:z.number().int().nonnegative().max(253402300799999),reason}).strict();
const reviewBody=z.discriminatedUnion('state',[
  z.object({expectedRevision:revision,state:z.literal('confirmed'),severity:z.enum(['ordinary','serious','safety']),performerAtFault:z.boolean(),reason}).strict(),
  z.object({expectedRevision:revision,state:z.literal('appealed'),reason}).strict(),
  z.object({expectedRevision:revision,state:z.literal('reversed'),reason}).strict(),
]);
const appealBody=z.object({expectedRevision:revision,reason}).strict();
const staff=['admin','moderator'], performers=['master','tow'];

function actor(c:AuthedCtx,roles:string[]){
  if(!c.user||c.user.status!=='active'||!c.user.roles.some(r=>roles.includes(r)))throw forbidden();
  return c.user;
}
function noQuery(c:AuthedCtx){if(c.query.size!==0)throw bad('quality_invalid_query');}
function queueQuery(q:URLSearchParams){
  const seen=new Set<string>();
  for(const key of q.keys()){
    if(!['limit','afterRecordedAt','afterCauseId'].includes(key)||seen.has(key))throw bad('quality_invalid_queue_filter');
    seen.add(key);
  }
  const limit=q.get('limit'), at=q.get('afterRecordedAt'), cause=q.get('afterCauseId');
  if(limit!==null&&(!/^[1-9][0-9]{0,2}$/.test(limit)||Number(limit)>200))throw bad('quality_invalid_queue_filter');
  if((at===null)!==(cause===null))throw bad('quality_invalid_queue_filter');
  return {limit:limit===null?undefined:Number(limit),after:at!==null&&cause!==null?{recordedAt:at,causeId:parse(id,cause)}:undefined};
}

/** Explicit registration only. No app wiring yet. Existing service-level live
 * ACL and revision locks remain authoritative; session actor never comes from body.
 */
export function registerPerformerQualityRoutes(router:Router,db:Db){
  const intake=new PerformerQualityIntake(db), review=new PerformerQualityReview(db);
  const appeal=new PerformerQualityAppeal(db), queue=new PerformerQualityAppealQueue(db);
  const detail=new PerformerQualityOwnDetail(db);
  router.get('/api/performer/quality/causes/:causeId',performers,(c:AuthedCtx)=>{
    const a=actor(c,performers);
    const values=new Map<string,number>();
    for(const [key,value] of c.query){
      if(!['limit','beforeRevision'].includes(key)||values.has(key)||!/^[1-9][0-9]{0,9}$/.test(value))throw bad('quality_invalid_history');
      values.set(key,Number(value));
    }
    return detail.read(a,parse(id,c.params.causeId),{limit:values.get('limit'),beforeRevision:values.get('beforeRevision')});
  });
  router.post('/api/staff/performer-quality/causes',staff,(c:AuthedCtx)=>{
    const a=actor(c,staff);noQuery(c);return intake.create(a,parse(intakeBody,c.body));
  });
  router.post('/api/staff/performer-quality/causes/:causeId/review',staff,(c:AuthedCtx)=>{
    const a=actor(c,staff);noQuery(c);return review.append(a,parse(id,c.params.causeId),parse(reviewBody,c.body));
  });
  router.get('/api/staff/performer-quality/appeals',staff,(c:AuthedCtx)=>
    queue.list(actor(c,staff),queueQuery(c.query)));
  router.post('/api/performer/quality/causes/:causeId/appeal',performers,(c:AuthedCtx)=>{
    const a=actor(c,performers);noQuery(c);return appeal.submit(a,parse(id,c.params.causeId),parse(appealBody,c.body));
  });
}
