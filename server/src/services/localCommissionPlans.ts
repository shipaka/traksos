import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {config} from '../config.ts';
import {localCampaignWindows,localDraftsOverlap,previewLocalCampaign,validateLocalCampaign,type LocalCampaignDraft} from '../domain/localCommissionDraft.ts';
type State='draft'|'approved'|'stopped';
type Row={id:string;created_by:string;service:LocalCampaignDraft['service'];region:LocalCampaignDraft['region'];zone:string;
  starts_at:Date;ends_at:Date;from_hour:number|null;until_hour:number|null;worker_rate_bps:number;reason:string;
  state:State;revision:number;created_at:Date;approved_at:Date|null;approval_reason:string|null;stopped_at:Date|null;stop_reason:string|null};
const columns='id,created_by,service,region,zone,starts_at,ends_at,from_hour,until_hour,worker_rate_bps,reason,state,revision,created_at,approved_at,approval_reason,stopped_at,stop_reason';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function id(v:string){if(typeof v!=='string'||!uuid.test(v))throw bad('invalid_id');}
function reason(v:string){if(typeof v!=='string'||v.trim().length<10||v.trim().length>500)throw bad('invalid_reason');return v.trim();}
function draftOf(r:Row):LocalCampaignDraft{
  const d:LocalCampaignDraft={service:r.service,region:r.region,zone:r.zone,fromMs:+new Date(r.starts_at),untilMs:+new Date(r.ends_at),
    hours:r.from_hour===null&&r.until_hour===null?null:{fromHour:r.from_hour!,untilHour:r.until_hour!},
    workerRateBps:r.worker_rate_bps,reason:r.reason};
  validateLocalCampaign(d);return d;
}
function dto(r:Row){
  return {id:r.id,...draftOf(r),state:r.state,revision:r.revision,createdAt:r.created_at,approvedAt:r.approved_at,
    approvalReason:r.approval_reason,stoppedAt:r.stopped_at,stopReason:r.stop_reason,
    activationSupported:false as const,rateApplied:false as const};
}
function normalized(d:LocalCampaignDraft){
  try{validateLocalCampaign(d);}catch{throw bad('invalid_local_campaign');}
  const out={...d,reason:reason(d.reason),hours:d.hours?{...d.hours}:null};
  if(!localCampaignWindows(out).length)throw bad('empty_campaign_window');
  return out;
}
function same(a:LocalCampaignDraft,b:LocalCampaignDraft){
  return a.service===b.service&&a.region===b.region&&a.zone===b.zone&&a.fromMs===b.fromMs&&a.untilMs===b.untilMs&&
    a.workerRateBps===b.workerRateBps&&a.reason===b.reason&&a.hours?.fromHour===b.hours?.fromHour&&a.hours?.untilHour===b.hours?.untilHour;
}
async function owner(q:Queryable,actor:AuthUser){
  if(config.adminPhones.length!==1||!await q.one(`select id from users where id=$1 and status='active'
    and deleted_at is null and delete_requested_at is null and owner_id is null and admin_preview_until is null
    and roles=array['admin']::text[] and phone=any($2::text[]) for share`,[actor.id,config.adminPhones]))throw forbidden();
}
async function lock(q:Queryable){await q.query("select pg_advisory_xact_lock(hashtext('commission-campaigns'))");}
async function clock(q:Queryable){
  const row=await q.one<{at:Date}>('select clock_timestamp() as at');
  if(!row||!Number.isFinite(+new Date(row.at)))throw Error('Missing database clock');return new Date(row.at);
}
async function audit(q:Queryable,actorId:string,action:string,r:Row){
  await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
    [actorId,action,r.id,{revision:r.revision,state:r.state,service:r.service,region:r.region,zone:r.zone}]);
}
/** Internal planning registry. Approval never authorizes or applies a rate.
 * Global campaigns remain independent, so conflicts are rechecked at any
 * future activation. No financial operation or order update. */
export class LocalCommissionPlans{
  constructor(private db:Db){}
  private guard(actor:AuthUser){
    if(config.sandboxInstance||this.db.driver!=='pg'||!actor||actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
    id(actor.id);
  }
  async save(actor:AuthUser,requestKey:string,input:LocalCampaignDraft){
    this.guard(actor);id(requestKey);const d=normalized(input);
    return this.db.tx(async q=>{
      await lock(q);await owner(q,actor);
      const old=await q.one<Row>(`select ${columns} from local_commission_plans where created_by=$1 and request_key=$2 for share`,[actor.id,requestKey]);
      if(old){if(!same(d,draftOf(old)))throw conflict('local_plan_replay_mismatch');return {...dto(old),replayed:true};}
      const at=await clock(q);if(d.fromMs<=+at)throw bad('past_campaign');
      const r=await q.one<Row>(`insert into local_commission_plans(created_by,request_key,service,region,zone,starts_at,ends_at,
        from_hour,until_hour,worker_rate_bps,reason,created_at)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning ${columns}`,
        [actor.id,requestKey,d.service,d.region,d.zone,new Date(d.fromMs),new Date(d.untilMs),
          d.hours?.fromHour??null,d.hours?.untilHour??null,d.workerRateBps,d.reason,at]);
      if(!r)throw Error('Missing inserted plan');
      await audit(q,actor.id,'ops.local_plan.saved',r);return {...dto(r),replayed:false};
    });
  }
  async list(actor:AuthUser,limit=30,after?:string){
    this.guard(actor);if(after!==undefined)id(after);
    if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw bad('invalid_limit');
    return this.db.tx(async q=>{
      await owner(q,actor);
      const rows=await q.query<Row>(`select ${columns} from local_commission_plans where created_by=$1
        and ($2::uuid is null or id>$2::uuid) order by id limit $3`,[actor.id,after??null,limit+1]);
      return {items:rows.slice(0,limit).map(dto),nextCursor:rows.length>limit?rows[limit-1].id:null};
    });
  }
  async review(actor:AuthUser,planId:string,revision:number,action:'approve'|'stop',why:string){
    this.guard(actor);id(planId);const note=reason(why);
    if(!Number.isSafeInteger(revision)||revision<1||revision>3||!['approve','stop'].includes(action))throw bad('invalid_plan_action');
    return this.db.tx(async q=>{
      await lock(q);await owner(q,actor);
      const r=await q.one<Row>(`select ${columns} from local_commission_plans where id=$1 and created_by=$2 for update`,[planId,actor.id]);
      if(!r)throw notFound();
      if(r.revision!==revision)throw conflict('local_plan_changed');
      const at=await clock(q);
      let next:Row|null;
      if(action==='approve'){
        if(r.state!=='draft'||+at>=+new Date(r.starts_at))throw conflict('local_plan_not_approvable');
        const d=draftOf(r);
        const global=await q.query<{id:string;service:string|null;starts_at:Date;ends_at:Date}>(`
          select id::text as id,service,starts_at,ends_at from commission_campaigns where enabled
          and (service=$1 or service is null) and starts_at<$3 and ends_at>$2 order by id limit 1001`,
          [d.service,new Date(d.fromMs),new Date(d.untilMs)]);
        const p=previewLocalCampaign(d,global.slice(0,1000).map(g=>({id:g.id,service:g.service,
          fromMs:+new Date(g.starts_at),untilMs:+new Date(g.ends_at)})),global.length<=1000);
        if(p.status!=='preview'||p.review!=='no_observed_conflict')throw conflict('local_plan_global_conflict_or_unknown');
        const local=await q.query<Row>(`select ${columns} from local_commission_plans where state='approved'
          and service=$1 and region=$2 and zone=$3 and starts_at<$5 and ends_at>$4 order by id limit 1001`,
          [d.service,d.region,d.zone,new Date(d.fromMs),new Date(d.untilMs)]);
        if(local.length>1000||local.some(v=>localDraftsOverlap(d,draftOf(v))))throw conflict('local_plan_overlap_or_unknown');
        next=await q.one<Row>(`update local_commission_plans set state='approved',revision=revision+1,
          approved_at=$2,approved_by=$3,approval_reason=$4 where id=$1 returning ${columns}`,[planId,at,actor.id,note]);
      }else{
        if(r.state==='stopped')throw conflict('local_plan_already_stopped');
        next=await q.one<Row>(`update local_commission_plans set state='stopped',revision=revision+1,
          stopped_at=$2,stopped_by=$3,stop_reason=$4 where id=$1 returning ${columns}`,[planId,at,actor.id,note]);
      }
      if(!next)throw Error('Missing reviewed plan');
      await audit(q,actor.id,action==='approve'?'ops.local_plan.approved':'ops.local_plan.stopped',next);
      return dto(next);
    });
  }
}
