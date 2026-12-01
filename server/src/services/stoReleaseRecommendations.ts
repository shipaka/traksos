import type {Db,Queryable} from '../db/index.ts';
import {publishRelease,acknowledgeRelease,sameReleaseBinding,
  type ReleaseBinding,type ReleaseItem,type ReleaseSnapshot} from '../domain/stoReleaseRecommendations.ts';

type Party='station'|'customer';
type Scope={binding:ReleaseBinding;party:Party;actor:string;status:string};
type User={id:string;roles:string[];owner_id:string|null;status:string};
type Booking={id:string;center_id:string;client_id:string;vehicle_id:string|null;status:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hash=/^[0-9a-f]{64}$/;

/** Trusted canonical catalogue/defect resolver, not caller-provided evidence.
 * Must check exact vehicle, legal/tenant scope and current read authority;
 * hold relevant locks in the same transaction. No new defect is created.
 */
export interface ReleaseReferenceAuthority {
  mayReference(q:Queryable,binding:ReleaseBinding,actor:string,item:ReleaseItem):Promise<boolean>;
}
export type ReleaseCommand=
  |{kind:'publish';expectedRevision:number;items:ReleaseItem[]}
  |{kind:'acknowledge';expectedRevision:number};

export class StoReleaseRecommendations {
  constructor(private readonly db:Db,private readonly authority:ReleaseReferenceAuthority,
    private readonly clock:()=>Date=()=>new Date()){}
  private async live(q:Queryable,sessionHash:string,bookingId:string):Promise<Scope>{
    if(!hash.test(sessionHash)||!uuid.test(bookingId))throw new Error('not_found');
    const u=await q.one<User>(
      `select u.id,u.roles,u.owner_id,u.status from sessions s join users u on u.id=s.user_id
         where s.token_hash=$1 and s.expires_at>clock_timestamp() and u.admin_preview_until is null
           and u.deleted_at is null and u.delete_requested_at is null for update of u,s`,[sessionHash]);
    if(!u||u.status!=='active'||u.roles.some(r=>r==='admin'||r==='moderator'))throw new Error('not_found');
    const b=await q.one<Booking>('select id,center_id,client_id,vehicle_id,status from service_bookings where id=$1 for update',[bookingId]);
    if(!b?.vehicle_id)throw new Error('not_found');
    const c=await q.one<{owner_id:string}>('select owner_id from service_centers where id=$1 for update',[b.center_id]);
    if(!c)throw new Error('not_found');
    const v=await q.one('select id from vehicles where id=$1 and owner_id=$2 for update',[b.vehicle_id,b.client_id]);
    if(!v)throw new Error('not_found');
    const station=u.roles.includes('service')&&u.id===c.owner_id;
    const customer=u.roles.includes('client')&&!u.owner_id&&u.id===b.client_id;
    if(station===customer)throw new Error('not_found');
    if(!await this.sessionLive(q,sessionHash,u.id))throw new Error('not_found');
    return {binding:{bookingId:b.id,centerId:b.center_id,vehicleId:b.vehicle_id,
      clientId:b.client_id,stationOwnerId:c.owner_id},party:station?'station':'customer',actor:u.id,status:b.status};
  }
  private sessionLive(q:Queryable,sessionHash:string,actor:string){
    return q.one('select 1 from sessions where token_hash=$1 and user_id=$2 and expires_at>clock_timestamp()',[sessionHash,actor]);
  }
  private async latest(q:Queryable,b:ReleaseBinding){
    const row=await q.one<{snapshot:ReleaseSnapshot}>(
      'select snapshot from sto_release_recommendation_revisions where booking_id=$1 order by revision desc limit 1',[b.bookingId]);
    if(row&&!sameReleaseBinding(row.snapshot,b))throw new Error('not_found');
    return row?.snapshot??null;
  }
  private async dto(q:Queryable,scope:Scope,snapshot:ReleaseSnapshot|null){
    if(!snapshot)return {party:scope.party,revision:0,items:[],publishedAtMs:null,acknowledgedAtMs:null};
    const items:ReleaseItem[]=[];
    for(const item of snapshot.items){
      const visible=(!item.unitRef&&!item.defectRef)||
        await this.authority.mayReference(q,scope.binding,scope.actor,item);
      // The advisory text was explicitly authored for both parties. References
      // themselves are reauthorized, never copied from the defect register.
      items.push(visible?{...item}:{...item,unitRef:null,defectRef:null});
    }
    return {party:scope.party,revision:snapshot.revision,items,
      publishedAtMs:snapshot.publishedAtMs,acknowledgedAtMs:snapshot.acknowledgedAtMs};
  }
  read(sessionHash:string,bookingId:string){
    return this.db.tx(async q=>{
      const s=await this.live(q,sessionHash,bookingId);
      const result=await this.dto(q,s,await this.latest(q,s.binding));
      if(!await this.sessionLive(q,sessionHash,s.actor))throw new Error('not_found');
      return result;
    });
  }
  change(sessionHash:string,bookingId:string,command:ReleaseCommand){
    return this.db.tx(async q=>{
      const s=await this.live(q,sessionHash,bookingId);
      if(!['ready','invoiced','closed'].includes(s.status))throw new Error('booking_not_ready');
      const prior=await this.latest(q,s.binding);
      const now=this.clock().getTime();
      let next:ReleaseSnapshot;
      if(command.kind==='publish'){
        if(s.party!=='station')throw new Error('not_found');
        next=publishRelease(s.binding,prior,command.expectedRevision,command.items,now);
        for(const item of next.items)
          if((item.unitRef||item.defectRef)&&!await this.authority.mayReference(q,s.binding,s.actor,item))
            throw new Error('reference_unavailable');
      }else if(command.kind==='acknowledge'){
        if(s.party!=='customer'||!prior)throw new Error('not_found');
        next=acknowledgeRelease(s.binding,prior,command.expectedRevision,now);
      }else throw new Error('invalid_command');
      if(!await this.sessionLive(q,sessionHash,s.actor))throw new Error('not_found');
      const saved=await q.one(
        `insert into sto_release_recommendation_revisions(booking_id,revision,actor_id,event,snapshot)
         select $1::uuid,$2::bigint,$3::uuid,$4::text,$5::jsonb
         where coalesce((select max(revision) from sto_release_recommendation_revisions where booking_id=$1),0)=$6::bigint
         on conflict(booking_id,revision) do nothing returning revision`,
        [bookingId,next.revision,s.actor,command.kind,JSON.stringify(next),command.expectedRevision]);
      if(!saved)throw new Error('revision_conflict');
      return this.dto(q,s,next);
    });
  }
}
