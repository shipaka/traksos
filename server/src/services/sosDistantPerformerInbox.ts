import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,HttpError} from '../http/router.ts';
import {sha256} from '../util.ts';
import {performerKindFor} from '../domain/dispatch.ts';
import {parseDistantOfferTerms} from '../domain/sosDistantConsent.ts';
import {distantGrantStatus,type DistantGrantFacts} from '../domain/sosDistantGrantStatus.ts';
import {projectDistantGrant} from './sosDistantPerformerGrant.ts';
import {decodeDistantCompensation} from './sosDistantCanonicalQuote.ts';

const id=z.string().uuid();
const cursor=z.object({offerId:id,revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER)}).strict();
const request=z.object({after:cursor.nullable()}).strict();
const PAGE=30;
interface Row {
  terms:unknown; compensation:unknown; order_id:string;offer_id:string;revision:string;performer_id:string;
  service:string; client_id:string;
  withdrawn:boolean;revoked:boolean;superseded:boolean;published:boolean;
  current_search:boolean;another_accepted:boolean;
  decision:'accept'|'decline'|null;
}
interface Actor {id:string;bearer:string}
const unavailable=()=>conflict('distant_unavailable','Раздел недоступен');
const noSession=()=>new HttpError(401,'unauthorized','Войдите снова');

/** Read-only historical projection. Single row-set query; no locks on a batch
 * of orders, no eligibility promise. Confirm/withdraw use their own order locks.
 * A page is a live view, not a frozen history. */
export class SosDistantPerformerInbox {
  constructor(private readonly db:Db,private readonly enabled:(q:Queryable)=>Promise<boolean>){}
  async list(actor:Actor,raw:unknown){
    const req=request.safeParse(raw);
    if(!req.success)throw bad('validation');
    if(!id.safeParse(actor.id).success||!/^[A-Za-z0-9_-]{43}$/.test(actor.bearer))throw noSession();
    if(this.db.driver!=='pg')throw unavailable();
    return this.db.tx(async q=>{
      const live=await q.one<{roles:string[]}>(`select u.roles from sessions s join users u on u.id=s.user_id
        where s.token_hash=$1 and s.user_id=$2 and s.expires_at>clock_timestamp()
        and u.status='active' and u.deleted_at is null for share of s,u`,[sha256(actor.bearer),actor.id]);
      if(!live)throw noSession();
      if(await this.enabled(q)!==true||!Array.isArray(live.roles)||
        !live.roles.some(r=>r==='master'||r==='tow'))throw unavailable();
      const after=req.data.after;
      // Exact own-grant cohort. Check current search using the same event
      // ordering as the mutation service; never infer acceptance from status.
      const rows=await q.query<Row>(`select g.terms,ps.compensation,g.order_id,g.offer_id,g.revision::text as revision,
        g.performer_id,o.service,o.client_id,
        (g.revoked_at is not null) as revoked,
        exists(select 1 from sos_distant_performer_grants n where n.offer_id=g.offer_id
          and n.revision>g.revision) as superseded,
        exists(select 1 from sos_distant_performer_withdrawals w where w.offer_id=g.offer_id
          and w.revision=g.revision) as withdrawn,
        exists(select 1 from sos_distant_offer_versions v where v.offer_id=g.offer_id and v.revision=g.revision
          and v.order_id=g.order_id and v.performer_id=g.performer_id and v.terms=g.terms) as published,
        (o.status='no_performer' and o.is_sos=true and o.performer_id is null and
          coalesce((select e.id::text from order_events e where e.order_id=o.id and e.type='no_performer'
            and e.id>coalesce((select max(n.id) from order_events n where n.order_id=o.id
              and n.type in ('retry','performer_dropped')),0) order by e.id desc limit 1),'')=g.terms->>'searchGeneration') as current_search,
        (select d.decision from sos_distant_offer_decisions d where d.offer_id=g.offer_id
          and d.revision=g.revision and d.order_id=g.order_id) as decision,
        exists(select 1 from sos_distant_offer_decisions d where d.order_id=g.order_id
          and d.search_event_id::text=g.terms->>'searchGeneration' and d.decision='accept'
          and (d.offer_id<>g.offer_id or d.revision<>g.revision)) as another_accepted
        from sos_distant_performer_grants g join orders o on o.id=g.order_id
        left join sos_distant_price_snapshots ps on ps.id::text=g.terms->>'pricingSnapshotId'
          and ps.order_id=g.order_id and ps.performer_id=g.performer_id and ps.offer_id=g.offer_id
          and ps.revision=g.revision and ps.terms=g.terms
        where g.performer_id=$1 and g.issued_at<=clock_timestamp()
          and (($2::uuid is null) or (g.offer_id,g.revision)<($2::uuid,$3::bigint))
        order by g.offer_id desc,g.revision desc limit $4`,
        [actor.id,after?.offerId??null,after?.revision??null,PAGE+1]);
      const clock=await q.one<{now:Date}>('select clock_timestamp() as now');
      if(!clock)throw unavailable();
      const now=new Date(clock.now).toISOString();
      const items=rows.slice(0,PAGE).map(row=>{
        const parsed=parseDistantOfferTerms(row.terms);
        if(!parsed.success)throw unavailable();
        const t=parsed.data;
        if(t.performerId!==actor.id||row.performer_id!==actor.id||t.orderId!==row.order_id||
          t.offerId!==row.offer_id||String(t.revision)!==row.revision||t.customerId!==row.client_id||
          t.service!==row.service||t.offeredAt>now)throw unavailable();
        const role=live.roles.includes(performerKindFor(t.service));
        const facts:DistantGrantFacts={withdrawn:row.withdrawn,revoked:row.revoked,
          superseded:row.superseded,currentSearch:row.current_search&&role,expired:t.expiresAt<=now,
          published:row.published,customerDecision:row.published?row.decision:null,anotherAccepted:row.another_accepted};
        const c=decodeDistantCompensation(row.compensation,t.callOutTotalKopecks);
        return {offer:projectDistantGrant(t,c),state:distantGrantStatus(facts),
          customerDecision:facts.customerDecision,
          mayWithdraw:row.published&&!row.withdrawn};
      });
      const last=items[items.length-1]?.offer;
      return {items,next:rows.length>PAGE&&last?{offerId:last.offerId,revision:last.revision}:null};
    });
  }
}
