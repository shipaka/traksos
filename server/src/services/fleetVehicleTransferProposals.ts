// Internal consent registry only. No method changes vehicle ownership or billing.
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, notFound } from '../http/router.ts';
import { ids } from './fleetOrganizationInvitations.ts';
import { readFleetVehicleTransferPreflight } from './fleetVehicleTransferPreflight.ts';

type Proposal={id:string;vehicle_id:string;source_owner_id:string;target_owner_id:string;
  validity_seconds:number;created_at:Date;expires_at:Date;accepted_at:Date|null;
  withdrawn_at:Date|null;withdrawn_by:string|null;invalidated_at:Date|null;expired:boolean};
async function vehicle(q:Queryable,id:string){
  const v=await q.one<{owner_id:string}>('select owner_id from vehicles where id=$1 for update',[id]);
  if(!v)throw notFound();
  return v;
}
async function checkAccounts(q:Queryable,source:string,target:string){
  const rows=await q.query<{id:string;eligible:boolean}>(`select id,
    (status='active' and deleted_at is null and delete_requested_at is null
      and admin_preview_until is null and roles=array['client']::text[] and owner_id is null) as eligible
    from users where id=any($1::uuid[]) order by id for share`,[[source,target]]);
  if(rows.length!==2||rows.some(r=>!r.eligible))throw forbidden();
}
async function proposal(q:Queryable,id:string){
  return q.one<Proposal>('select *,expires_at<=clock_timestamp() as expired from fleet_vehicle_transfer_proposals where id=$1 for update',[id]);
}
function result(p:Proposal,replayed:boolean){
  return {id:p.id,acceptedAt:p.accepted_at,withdrawnAt:p.withdrawn_at,
    invalidatedAt:p.invalidated_at,expiresAt:p.expires_at,expired:p.expired,replayed,
    transferAuthorized:false as const};
}
export class FleetVehicleTransferProposals{
  constructor(private db:Db){}
  async propose(actor:string,target:string,vehicleId:string,id:string,validitySeconds:number){
    ids(actor,target,vehicleId,id);
    if(actor===target||!Number.isInteger(validitySeconds)||validitySeconds<60||validitySeconds>604800)throw bad('invalid_transfer_proposal');
    return this.db.tx(async q=>{
      const v=await vehicle(q,vehicleId);
      if(v.owner_id!==actor)throw forbidden();
      await checkAccounts(q,actor,target);
      const existing=await proposal(q,id);
      if(existing){
        if(existing.source_owner_id!==actor||existing.target_owner_id!==target||existing.vehicle_id!==vehicleId||existing.validity_seconds!==validitySeconds)throw conflict('proposal_key_conflict');
        return result(existing,true);
      }
      await q.query(`insert into fleet_vehicle_transfer_proposals
        (id,vehicle_id,source_owner_id,target_owner_id,validity_seconds,expires_at)
        values ($1,$2,$3,$4,$5,clock_timestamp()+$5::integer*interval '1 second')`,
        [id,vehicleId,actor,target,validitySeconds]);
      return result((await proposal(q,id))!,false);
    });
  }
  async accept(actor:string,id:string){
    ids(actor,id);
    return this.db.tx(async q=>{
      const hint=await q.one<Pick<Proposal,'vehicle_id'|'source_owner_id'|'target_owner_id'>>(
        'select vehicle_id,source_owner_id,target_owner_id from fleet_vehicle_transfer_proposals where id=$1 and target_owner_id=$2',[id,actor]);
      if(!hint)throw notFound();
      const v=await vehicle(q,hint.vehicle_id);
      await checkAccounts(q,hint.source_owner_id,hint.target_owner_id);
      const p=await proposal(q,id);
      if(!p||p.target_owner_id!==actor||v.owner_id!==p.source_owner_id||p.withdrawn_at||p.invalidated_at||p.expired)throw conflict('proposal_inactive');
      if(p.accepted_at)return result(p,true);
      // A blocker is not a legal decision. Re-evaluation is still required
      // before any future execution, even if both parties consent.
      const check=await readFleetVehicleTransferPreflight(q,p.source_owner_id,p.vehicle_id);
      if(check.blockers.length)throw conflict('transfer_review_required');
      const changed=await q.one<{id:string}>(`with stamp as (select clock_timestamp() as at)
        update fleet_vehicle_transfer_proposals set accepted_at=stamp.at
        from stamp where id=$1 and accepted_at is null and expires_at>stamp.at returning id`,[id]);
      if(!changed)throw conflict('proposal_inactive');
      return result((await proposal(q,id))!,false);
    });
  }
  async withdraw(actor:string,id:string){
    ids(actor,id);
    return this.db.tx(async q=>{
      const hint=await q.one<{vehicle_id:string}>('select vehicle_id from fleet_vehicle_transfer_proposals where id=$1 and $2 in (source_owner_id,target_owner_id)',[id,actor]);
      if(!hint)throw notFound();
      await vehicle(q,hint.vehicle_id);
      const account=await q.one<{active:boolean}>(`select (status='active' and deleted_at is null and delete_requested_at is null and admin_preview_until is null) as active from users where id=$1 for share`,[actor]);
      if(!account?.active)throw forbidden();
      const p=await proposal(q,id);
      if(!p||![p.source_owner_id,p.target_owner_id].includes(actor))throw notFound();
      if(p.withdrawn_at||p.invalidated_at)return result(p,true);
      await q.query('update fleet_vehicle_transfer_proposals set withdrawn_at=clock_timestamp(),withdrawn_by=$2 where id=$1',[id,actor]);
      return result((await proposal(q,id))!,false);
    });
  }
}
