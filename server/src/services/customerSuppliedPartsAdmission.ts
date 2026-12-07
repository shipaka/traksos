import type {Db} from '../db/index.ts';
import type {PartsActor} from './customerSuppliedPartsStore.ts';
import type {CustomerPartsRouteGate} from '../http/customerSuppliedPartsRoutes.ts';

type Lane='read'|'write'|'photo_upload'|'photo_read';
const limits:Record<Lane,number>={read:30,write:10,photo_upload:4,photo_read:40};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** One persistent row per account/lane. Never resets on session replacement,
 * order switch, process restart or concurrent app instance. Fixed minute
 * windows permit bursts near boundaries; numbers are provisional. */
export class PgCustomerPartsAdmission implements CustomerPartsRouteGate {
  constructor(private db:Db,private primaryReady:()=>boolean){
    if(db.driver!=='pg'||typeof primaryReady!=='function')throw Error('canonical parts admission gate required');
  }
  enabled(){return this.primaryReady()===true;}
  async admit(actor:PartsActor,orderId:string,lane:Lane):Promise<boolean>{
    if(!this.enabled()||!uuid.test(actor?.userId)||!uuid.test(orderId)||!/^[a-f0-9]{64}$/.test(actor.sessionHash)||
      !Object.prototype.hasOwnProperty.call(limits,lane))return false;
    return this.db.tx(async q=>{
      const session=await q.one<{id:string}>(`select u.id from users u join sessions s on s.user_id=u.id
        where u.id=$1 and s.token_hash=$2 and s.expires_at>clock_timestamp() and u.status='active'
        and u.deleted_at is null and u.delete_requested_at is null and u.admin_preview_until is null
        and u.roles in (array['client']::text[],array['driver']::text[],array['master']::text[]) for share of u,s`,[actor.userId,actor.sessionHash]);
      if(session?.id!==actor.userId||!this.enabled())return false;
      const row=await q.one<{used:number}>(`insert into customer_parts_admission(account_id,lane,bucket,used)
        values($1,$2,floor(extract(epoch from clock_timestamp())/60)::bigint,1)
        on conflict(account_id,lane) do update set
          bucket=excluded.bucket,
          used=case when excluded.bucket>customer_parts_admission.bucket then 1 else customer_parts_admission.used+1 end
        where excluded.bucket>customer_parts_admission.bucket
          or (excluded.bucket=customer_parts_admission.bucket and customer_parts_admission.used<$3)
        returning used`,[actor.userId,lane,limits[lane]]);
      return this.enabled()&&!!row&&Number.isInteger(row.used)&&row.used>=1&&row.used<=limits[lane];
    });
  }
}
