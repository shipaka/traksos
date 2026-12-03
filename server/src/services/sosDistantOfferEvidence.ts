import type {Queryable} from '../db/index.ts';
import {performerKindFor} from '../domain/dispatch.ts';
import {parseDistantOfferTerms,type DistantOfferTerms} from '../domain/sosDistantConsent.ts';
import {checkDistantPrice,type DistantPriceEvidence} from '../domain/sosDistantPrice.ts';
import type {DistantOfferAuthority} from './sosDistantOfferStore.ts';

interface Profile {
  status:string; deleted_at:unknown; roles:string[]; kind:string;
  specialties:string[]; paused:boolean; verification:string;
  brands:Record<string,string>|null; extras:{vacation?:boolean;takes?:string[]}|null;
  accepts_group:boolean;
}
interface Order {
  service:string; client_id:string; brand:string|null; cargo:string|null;
  group_trip:boolean; verified_only:boolean;
}
/** Locked canonical sources must be supplied by the eventual composition.
 * Availability includes schedule, existing jobs/reservations, debt and all
 * concurrent writes, not merely a current online flag. No network here. */
export interface DistantEvidenceSources {
  enabled(q:Queryable):Promise<boolean>;
  readApprovedPrice(q:Queryable,terms:DistantOfferTerms):Promise<DistantPriceEvidence|null>;
  lockAvailability(q:Queryable,terms:DistantOfferTerms):Promise<boolean>;
}
export function eligibleDistantProfile(p:Profile,o:Order,terms:DistantOfferTerms){
  const kind=performerKindFor(o.service);
  if(p.status!=='active'||p.deleted_at!==null||!Array.isArray(p.roles)||!p.roles.includes(kind)||
    p.kind!==kind||p.paused!==false||p.extras?.vacation===true||
    o.client_id!==terms.customerId||o.service!==terms.service||
    (o.verified_only&&p.verification!=='approved')||
    (kind==='master'&&(!Array.isArray(p.specialties)||!p.specialties.includes(o.service)))||
    (o.group_trip&&p.accepts_group!==true))return false;
  if(o.brand&&p.brands&&Object.hasOwn(p.brands,o.brand)&&p.brands[o.brand]==='refuse')return false;
  if(kind==='tow'&&o.cargo&&p.extras?.takes?.length&&!p.extras.takes.includes(o.cargo))return false;
  return true;
}

/** Called only inside the store's order-lock transaction. The withdrawal
 * producer MUST acquire that same order lock before writing its receipt.
 * Live eligibility is evidence for an intent, never a booking guarantee. */
export function createDistantOfferAuthority(sources:DistantEvidenceSources):DistantOfferAuthority{
  return {
    enabled:q=>sources.enabled(q),
    async verifyProposal(q,terms){
      const denied={performerEligible:false,pricingSnapshotCurrent:false};
      const receipt=await q.one<{terms:unknown}>(`select c.terms
        from sos_distant_performer_consents c
        where c.order_id=$1 and c.performer_id=$2 and c.offer_id=$3 and c.revision=$4
          and c.consented_at<=clock_timestamp()
          and not exists(select 1 from sos_distant_performer_withdrawals w
            where w.offer_id=c.offer_id and w.revision=c.revision)
          and not exists(select 1 from sos_distant_performer_grants g
            where g.offer_id=c.offer_id and g.revision=c.revision and g.revoked_at is not null)
        for share of c`,[terms.orderId,terms.performerId,terms.offerId,terms.revision]);
      const exact=parseDistantOfferTerms(receipt?.terms);
      if(!exact.success||JSON.stringify(exact.data)!==JSON.stringify(terms))return denied;
      const order=await q.one<Order>(`select service,client_id,brand,cargo,group_trip,verified_only
        from orders where id=$1 and status='no_performer' and is_sos=true`,[terms.orderId]);
      const p=await q.one<Profile>(`select u.status,u.deleted_at,u.roles,p.kind,p.specialties,p.paused,
        p.verification,p.brands,p.extras,p.accepts_group
        from users u join performer_profiles p on p.user_id=u.id where u.id=$1 for update of p for share of u`,[terms.performerId]);
      if(!p||!order||!eligibleDistantProfile(p,order,terms))return denied;
      const block=await q.one(`select 1 from performer_blocks where client_id=$1 and performer_id=$2
        union select 1 from client_prefs where client_id=$1 and performer_id=$2 and pref='hide'`,
        [terms.customerId,terms.performerId]);
      if(block||await sources.lockAvailability(q,terms)!==true)return denied;
      const evidence=await sources.readApprovedPrice(q,terms);
      return {performerEligible:true,pricingSnapshotCurrent:evidence!==null&&
        checkDistantPrice(evidence,terms.callOutTotalKopecks)};
    },
  };
}
