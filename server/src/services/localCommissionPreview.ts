import type {Db} from '../db/index.ts';
import {bad,forbidden,type AuthUser} from '../http/router.ts';
import {config} from '../config.ts';
import {previewLocalCampaign,validateLocalCampaign,type LocalCampaignDraft} from '../domain/localCommissionDraft.ts';
const LIMIT=1000;
export async function readLocalCampaignPreview(db:Db,actor:AuthUser,draft:LocalCampaignDraft,now:()=>Date){
  if(config.sandboxInstance||db.driver!=='pg'||actor.status!=='active'||!actor.roles.includes('admin')||config.adminPhones.length!==1)
    throw forbidden();
  try{validateLocalCampaign(draft);}catch{throw bad('invalid_local_campaign');}
  if(draft.fromMs<+now())throw bad('past_campaign');
  return db.tx(async q=>{
    await q.query('set transaction isolation level repeatable read');
    if(!await q.one(`select id from users where id=$1 and status='active' and deleted_at is null
      and delete_requested_at is null and owner_id is null and admin_preview_until is null
      and roles=array['admin']::text[] and phone=any($2::text[]) for share`,[actor.id,config.adminPhones]))throw forbidden();
    const clock=await q.one<{asOf:Date}>('select transaction_timestamp() as "asOf"');
    if(!clock||!Number.isFinite(+new Date(clock.asOf))||draft.fromMs<+new Date(clock.asOf))throw bad('past_campaign');
    const rows=await q.query<{id:string;service:string|null;starts_at:Date;ends_at:Date}>(`
      select id::text as id,service,starts_at,ends_at from commission_campaigns
      where enabled and starts_at<$2 and ends_at>$1 and (service=$3 or service is null)
      order by id limit $4`,[new Date(draft.fromMs),new Date(draft.untilMs),draft.service,LIMIT+1]);
    return {...previewLocalCampaign(draft,rows.slice(0,LIMIT).map(r=>({id:r.id,service:r.service,
      fromMs:+new Date(r.starts_at),untilMs:+new Date(r.ends_at)})),rows.length<=LIMIT),
      asOf:new Date(clock.asOf).toISOString(),timezone:'Europe/Moscow' as const};
  });
}
