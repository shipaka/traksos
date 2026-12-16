import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,parse,type Router,type AuthedCtx} from './router.ts';
import {ReservationAgreement} from '../services/reservationAgreement.ts';
import type {OrdersService} from '../services/orders.ts';
import type {SettingsService} from '../services/settings.ts';
import type {OffersService} from '../services/offers.ts';
const root='/api/planned-visits/negotiations';
const id=z.string().uuid();
const version=z.number().int().positive().max(2147483646);
const request=z.object({intentId:id,performerId:id,requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/)}).strict();
const selection=z.object({version,startsAt:z.string().max(24),endsAt:z.string().max(24)}).strict();
const estimateSite=z.object({regionId:z.enum(['spb','lo','other']),zoneId:z.string().min(1).max(32),address:z.string().trim().min(3).max(500),tier:z.enum(['eco','comfort','pro'])}).strict();
const quoteRequest=z.object({version,site:estimateSite}).strict();
const acknowledge=z.object({version,quoteId:id}).strict();
const shareScope=z.object({version,quoteId:id,description:z.string().trim().min(5).max(1000)}).strict();
const decideScope=z.object({version,scopeId:id,accept:z.boolean()}).strict();
const minute=z.number().int().min(0).max(1440);
const proposePrice=z.object({version,scopeId:id,callOut:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  buffers:z.object({prepMinutes:minute,travelMinutes:minute.min(1),afterMinutes:minute.min(1)}).strict()}).strict();
const reviewPrice=z.object({version,priceId:id}).strict();
const sandboxPreparation=z.object({version,priceId:id,requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/)}).strict();
const sandboxConfirmation=z.object({version,draftId:id}).strict();
const sandboxCancellation=z.object({orderId:id,reason:z.string().trim().min(5).max(300)}).strict();
const cancellation=z.object({version,reason:z.string().trim().min(5).max(300)}).strict();
type Row={id:string;performer_id:string;planned_intent_id:string|null;status:string;agreement_version:number;starts_at:Date|string;ends_at:Date|string;requested_starts_at:Date|string|null;requested_ends_at:Date|string|null};
function receipt(row:Row){
  if(!row.planned_intent_id||!['proposed','selected','cancelled'].includes(row.status))throw Error('Unexpected planned negotiation');
  return {kind:'planned_negotiation' as const,id:row.id,intentId:row.planned_intent_id,performerId:row.performer_id,status:row.status,version:row.agreement_version,
    startsAt:row.starts_at,endsAt:row.ends_at,requestedStartsAt:row.requested_starts_at,requestedEndsAt:row.requested_ends_at,
    bookingConfirmed:false,orderCreated:false};
}
/** Explicit PG pilot only; no generic reservation endpoint or confirmation route. */
export function registerPlannedVisitNegotiationRoutes(r:Router,db:Db,orders:Pick<OrdersService,'busyWith'|'fleetGate'>,enabled:boolean,now:()=>Date,settings:Pick<SettingsService,'all'|'plannedCheckoutSnapshot'>,offers:Pick<OffersService,'plannedCheckoutTerms'|'current'>,sandboxBooking=false){
  if(!enabled||db.driver!=='pg')return false;
  const svc=new ReservationAgreement(db,orders,now);
  const parties=['client','master','tow'];
  r.get(root,parties,async(c:AuthedCtx)=>{
    const seen=new Set<string>();
    for(const [key] of c.query){
      if(!['page','side'].includes(key)||seen.has(key))throw bad('bad_planned_query','Проверьте параметры списка');
      seen.add(key);
    }
    const raw=c.query.get('page')??'1';
    if(!/^[1-9][0-9]{0,4}$/.test(raw)||Number(raw)>10000)throw bad('bad_planned_page','Выберите страницу');
    const page=Number(raw);
    const side=parse(z.enum(['all','owner','performer']),c.query.get('side')??'all');
    // Only participants with current roles and the current fleet ownership.
    // No phone, name, address, request key, private schedule, or vehicle details.
    const rows=await db.query<Row&{side:'owner'|'performer';performer_id:string;service:string;deadline:'elapsed'|'expired'|null}>(`
      select r.id,r.planned_intent_id,r.status,r.agreement_version,r.starts_at,r.ends_at,
        r.requested_starts_at,r.requested_ends_at,r.performer_id,i.service,
        case when r.client_id=$1 then 'owner' else 'performer' end as side,
        case
          when r.status in ('proposed','selected') and r.starts_at<=$4::timestamptz then 'elapsed'
          when r.status='cancelled' and exists(
            select 1 from performer_time_reservation_events e
            where e.reservation_id=r.id and e.event_type='proposal_expired'
              and e.details->>'version'=r.agreement_version::text
          ) then 'expired'
          else null
        end as deadline
      from performer_time_reservations r
      join planned_order_intents i on i.id=r.planned_intent_id and i.owner_id=r.client_id
      join vehicles v on v.id=i.vehicle_id and v.owner_id=i.owner_id
      join users o on o.id=i.owner_id and o.status='active' and o.deleted_at is null
        and o.owner_id is null and 'client'=any(o.roles) and not ('driver'=any(o.roles))
      join users a on a.id=$1 and a.status='active' and a.deleted_at is null
      where r.order_id is null and r.agreement_version>0 and r.status in ('proposed','selected','cancelled')
        and ((($3='all' or $3='owner') and r.client_id=a.id and a.owner_id is null and 'client'=any(a.roles) and not ('driver'=any(a.roles)))
          or (($3='all' or $3='performer') and r.performer_id=a.id and exists(select 1 from performer_profiles p where p.user_id=a.id
            and p.kind in ('master','tow') and p.kind=any(a.roles))))
      order by r.starts_at desc,r.id desc limit 31 offset $2`,[c.user.id,(page-1)*30,side,now()]);
    return {kind:'planned_negotiations',page,pageSize:30,hasMore:rows.length>30,items:rows.slice(0,30).map(row=>({...receipt(row),side:row.side,service:row.service,deadline:row.deadline}))};
  });
  r.get(root+'/candidates/:id',['client'],(c:AuthedCtx)=>svc.knownCandidates(c.user,parse(id,c.params.id)));
  r.post(root,['client'],async(c:AuthedCtx)=>{
    const b=parse(request,c.body);
    return receipt(await svc.requestForIntent(c.user,b.intentId,b.performerId,b.requestKey,true));
  });
  r.post(root+'/:id/select',['master','tow'],async(c:AuthedCtx)=>{
    const b=parse(selection,c.body);
    return receipt(await svc.select(c.user,parse(id,c.params.id),b.version,{startsAt:b.startsAt,endsAt:b.endsAt},true));
  });
  r.get(root+'/:id/time-check',parties,async(c:AuthedCtx)=>{
    const revisions=c.query.getAll('version');
    if(revisions.length!==1||Array.from(c.query.keys()).some(k=>k!=='version')||!/^[1-9][0-9]{0,9}$/.test(revisions[0]))
      throw bad('bad_planned_query','Укажите точную версию предложения');
    return svc.inspectPlannedTime(c.user,parse(id,c.params.id),parse(version,Number(revisions[0])));
  });
  r.post(root+'/:id/estimate',['client'],async(c:AuthedCtx)=>{
    const b=parse(quoteRequest,c.body),reservationId=parse(id,c.params.id);
    const quote=await svc.quotePlanned(c.user,reservationId,b.version,b.site,settings);
    return {kind:'planned_estimate' as const,reservationId,quoteId:quote.id,version:quote.reservation_version,
      snapshot:quote.snapshot,financialConsent:false,bookingConfirmed:false,orderCreated:false};
  });
  r.post(root+'/:id/estimate/acknowledge',['client'],async(c:AuthedCtx)=>{
    const b=parse(acknowledge,c.body),reservationId=parse(id,c.params.id);
    const result=await svc.acknowledgePlannedEstimate(c.user,reservationId,b.version,b.quoteId,settings);
    return {kind:'planned_estimate_ack' as const,reservationId,quoteId:result.id,version:b.version,snapshot:result.snapshot,
      acknowledged:true,financialConsent:false,bookingConfirmed:false,orderCreated:false};
  });
  r.get(root+'/:id/scope',parties,async(c:AuthedCtx)=>{
    const values=c.query.getAll('version');
    if(values.length!==1||Array.from(c.query.keys()).some(k=>k!=='version')||!/^[1-9][0-9]{0,9}$/.test(values[0]))
      throw bad('bad_planned_query','Укажите точную версию предложения');
    return svc.readPlannedScope(c.user,parse(id,c.params.id),parse(version,Number(values[0])),settings);
  });
  r.post(root+'/:id/scope',['client'],async(c:AuthedCtx)=>{
    const b=parse(shareScope,c.body);
    return svc.sharePlannedScope(c.user,parse(id,c.params.id),b.version,b.quoteId,b.description,settings);
  });
  r.post(root+'/:id/scope/decision',['master','tow'],async(c:AuthedCtx)=>{
    const b=parse(decideScope,c.body);
    return svc.decidePlannedScope(c.user,parse(id,c.params.id),b.version,b.scopeId,b.accept,settings);
  });
  r.get(root+'/:id/price',parties,async(c:AuthedCtx)=>{
    const values=c.query.getAll('version');
    if(values.length!==1||Array.from(c.query.keys()).some(k=>k!=='version')||!/^[1-9][0-9]{0,9}$/.test(values[0]))
      throw bad('bad_planned_query','Укажите точную версию предложения');
    return svc.readPlannedPrice(c.user,parse(id,c.params.id),parse(version,Number(values[0])),settings);
  });
  r.post(root+'/:id/price',['master','tow'],async(c:AuthedCtx)=>{
    const b=parse(proposePrice,c.body);
    return svc.proposePlannedPrice(c.user,parse(id,c.params.id),b.version,b.scopeId,b.callOut,b.buffers,settings);
  });
  r.post(root+'/:id/price/review',['client'],async(c:AuthedCtx)=>{
    const b=parse(reviewPrice,c.body);
    return svc.reviewPlannedPrice(c.user,parse(id,c.params.id),b.version,b.priceId,settings);
  });
  r.get(root+'/:id/checkout-readiness',['client'],async(c:AuthedCtx)=>{
    const revisions=c.query.getAll('version'),prices=c.query.getAll('priceId');
    if(revisions.length!==1||prices.length!==1||Array.from(c.query.keys()).some(k=>!['version','priceId'].includes(k))||!/^[1-9][0-9]{0,9}$/.test(revisions[0]))
      throw bad('bad_planned_query','Укажите точную версию и предложение цены');
    return svc.plannedCheckoutReadiness(c.user,parse(id,c.params.id),parse(version,Number(revisions[0])),parse(id,prices[0]),settings,offers,orders);
  });
  if(sandboxBooking){
    r.get(root+'/sandbox-bookings',parties,async(c:AuthedCtx)=>{
      const raw=c.query.get('page')??'1', seen=new Set<string>();
      for(const [key] of c.query){
        if(!['page','side'].includes(key)||seen.has(key))throw bad('bad_planned_query','Проверьте параметры списка записей');
        seen.add(key);
      }
      if(!/^[1-9][0-9]{0,4}$/.test(raw)||Number(raw)>10000)throw bad('bad_planned_page','Выберите страницу');
      const page=Number(raw),side=parse(z.enum(['owner','performer']),c.query.get('side'));
      return svc.listPlannedSandboxBookings(c.user,page,side);
    });
    r.get(root+'/:id/sandbox-booking',parties,(c:AuthedCtx)=>{
      if(Array.from(c.query.keys()).length)throw bad('bad_planned_query','Запись определяется по её номеру');
      return svc.readPlannedSandboxBooking(c.user,parse(id,c.params.id));
    });
    r.post(root+'/:id/sandbox-checkout-draft',['client'],(c:AuthedCtx)=>{
      const b=parse(sandboxPreparation,c.body);
      return svc.preparePlannedCheckoutDraft(c.user,parse(id,c.params.id),b.version,b.priceId,b.requestKey,settings,offers,orders);
    });
    r.post(root+'/:id/sandbox-cancel',['client'],(c:AuthedCtx)=>{
      const b=parse(sandboxCancellation,c.body);
      return svc.cancelPlannedSandbox(c.user,parse(id,c.params.id),b.orderId,b.reason);
    });
    r.post(root+'/:id/sandbox-confirm',['client'],(c:AuthedCtx)=>{
      const b=parse(sandboxConfirmation,c.body);
      return svc.confirmPlannedSandbox(c.user,parse(id,c.params.id),b.version,b.draftId,settings,offers,orders);
    });
  }
  r.post(root+'/:id/cancel',parties,async(c:AuthedCtx)=>{
    const b=parse(cancellation,c.body);
    return receipt(await svc.cancel(c.user,parse(id,c.params.id),b.version,b.reason,true));
  });
  return true;
}
