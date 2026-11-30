import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { requireTowServiceDisclosure } from './towServiceDisclosure.ts';
import { technicalView, technicalFingerprint } from '../domain/towServiceTechnical.ts';

const id=z.string().uuid().transform(v=>v.toLowerCase());
const hash=z.string().regex(/^[a-f0-9]{64}$/);
type Decision={id:string;disclosure_id:string;payer_id:string;data_hash:string;revoked_at:Date|null};

async function facts(q:Queryable,actor:string,booking:string,tow:string,role:'payer'|'recipient'){
  // Reuse canonical live ACL + the original consent's advisory lock and row
  // locks. All further evidence is read and written in this transaction.
  const {scope,basisId}=await requireTowServiceDisclosure(q,actor,booking,tow,role);
  const row=await q.one<{cargo:string|null;need:string|null}>(
    'select o.cargo,b.need from orders o,service_bookings b where o.id=$1 and b.id=$2',
    [scope.towOrderId,scope.serviceBookingId]);
  if(!row)throw new Error('handoff_scope_unavailable');
  const view=technicalView(row.cargo,row.need);
  return {scope,basisId,view,hash:technicalFingerprint(basisId,view)};
}
async function active(q:Queryable,basis:string){
  return q.one<Decision>('select * from tow_service_technical_consents where disclosure_id=$1 and revoked_at is null for update',[basis]);
}
async function audit(q:Queryable,actor:string,action:string,target:string){
  await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
    [actor,action,target,{version:1}]);
}

/** A second explicit consent, never implied by the earlier ETA consent.
 * No general-purpose data export, no storage of raw fault descriptions. */
export class TowServiceTechnical {
  constructor(private db:Db,private now:()=>Date){}
  private pg(){if(this.db.driver!=='pg')throw new Error('handoff_pg_required');}

  async preview(actorId:string,bookingId:string,towId:string){
    this.pg();
    const [actor,booking,tow]=[actorId,bookingId,towId].map(v=>id.parse(v));
    return this.db.tx(async q=>{
      const f=await facts(q,actor,booking,tow,'payer'), prior=await active(q,f.basisId);
      return {bookingId:booking,towOrderId:tow,centerId:f.scope.centerId,view:f.view,
        dataHash:f.hash,activeDecision:prior?{id:prior.id,matchesData:prior.data_hash===f.hash}:null};
    });
  }

  async grant(actorId:string,bookingId:string,towId:string,decisionId:string,expectedHash:string,explicitConsent:true){
    this.pg();
    const [actor,booking,tow,decision]=[actorId,bookingId,towId,decisionId].map(v=>id.parse(v));
    const expected=hash.parse(expectedHash);
    z.literal(true).parse(explicitConsent);
    return this.db.tx(async q=>{
      const f=await facts(q,actor,booking,tow,'payer');
      if(f.hash!==expected)throw new Error('handoff_technical_data_changed');
      if(!f.view.transportedKind&&!f.view.requestedRepairCategory)throw new Error('handoff_technical_empty');
      const prior=await q.one<Decision>('select * from tow_service_technical_consents where id=$1',[decision]);
      if(prior){
        if(prior.disclosure_id!==f.basisId||prior.payer_id!==actor||prior.data_hash!==expected||prior.revoked_at)
          throw new Error('handoff_technical_conflict');
        return {id:decision,granted:true as const};
      }
      if(await active(q,f.basisId))throw new Error('handoff_technical_active');
      await q.query('insert into tow_service_technical_consents(id,disclosure_id,payer_id,data_hash,granted_at) values($1,$2,$3,$4,$5)',
        [decision,f.basisId,actor,expected,this.now()]);
      await audit(q,actor,'tow_service.technical_granted',decision);
      return {id:decision,granted:true as const};
    });
  }

  async revoke(actorId:string,decisionId:string){
    this.pg();
    const actor=id.parse(actorId),decision=id.parse(decisionId);
    return this.db.tx(async q=>{
      const first=await q.one<{booking_id:string}>(`
        select d.booking_id from tow_service_technical_consents t
        join tow_service_disclosures d on d.id=t.disclosure_id
        where t.id=$1 and t.payer_id=$2`,[decision,actor]);
      if(!first)throw new Error('handoff_decision_unavailable');
      await q.query('select pg_advisory_xact_lock(hashtext($1))',['tow-disclosure:'+first.booking_id]);
      const owner=await q.one("select id from users where id=$1 and status='active' and 'client'=any(roles) and owner_id is null and admin_preview_until is null and deleted_at is null and delete_requested_at is null for share",[actor]);
      if(!owner)throw new Error('handoff_decision_unavailable');
      const row=await q.one<Decision>('select * from tow_service_technical_consents where id=$1 and payer_id=$2 for update',[decision,actor]);
      if(!row)throw new Error('handoff_decision_unavailable');
      if(!row.revoked_at){
        await q.query('update tow_service_technical_consents set revoked_at=$2 where id=$1',[decision,this.now()]);
        await audit(q,actor,'tow_service.technical_revoked',decision);
      }
      return {id:decision,revoked:true as const};
    });
  }

  async read(actorId:string,bookingId:string,towId:string){
    this.pg();
    const [actor,booking,tow]=[actorId,bookingId,towId].map(v=>id.parse(v));
    return this.db.tx(async q=>{
      const f=await facts(q,actor,booking,tow,'recipient'), prior=await active(q,f.basisId);
      if(!prior||prior.payer_id!==f.scope.payerId)return null;
      if(prior.data_hash!==f.hash){
        // Observed change permanently invalidates this decision, even if the
        // earlier values are restored later. An unseen transient change is
        // not detected; canonical mutation integration is a later gate.
        await q.query('update tow_service_technical_consents set revoked_at=$2 where id=$1',[prior.id,this.now()]);
        await audit(q,actor,'tow_service.technical_invalidated',prior.id);
        return null;
      }
      await audit(q,actor,'tow_service.technical_read',prior.id);
      return {bookingId:booking,towOrderId:tow,view:f.view};
    });
  }
}
