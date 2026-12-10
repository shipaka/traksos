// Торги для всех услуг. Заявка, которую не взяли приоритетные (вы с отцом), уходит всем подходящим
// исполнителям рядом как звонок. Каждый откликается: «Беру за обычную цену» или своя цена (85–130%).
// Клиент видит один список с сортировками «Рекомендуем / Дешевле / Быстрее / Ближе» и выбирает.
// SOS: таймер управляет волнами поиска, но выбор предложения остаётся за клиентом.

import type { Db } from '../db/index.ts';
import type { SettingsService } from './settings.ts';
import type { Notifier } from './notify.ts';
import type { OrdersService } from './orders.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';
import { rankCandidates, performerKindFor, type Candidate } from '../domain/dispatch.ts';
import { offerLimits, sortOffers, etaMinutes, type Sort } from '../domain/offers.ts';
import type { Settings } from '../domain/defaults.ts';
import { rub } from '../util.ts';
import { policyFor, withinStage, type VerifiedRoadEta, type SosSearchStage } from '../domain/progressiveSos.ts';
import { classifyNoPerformerReason, type NoPerformerReason, type PartnerPresence } from '../domain/noPerformerReason.ts';

type ReviewedOffer = { price:number; hourPrice:number|null; etaMinutes:number; extras?:{prepay:string|null;weekendPct:number|null;nightPct:number|null;waitRate:number|null} };

export class AuctionService {
  constructor(private db: Db, private settings: SettingsService, private notifier: Notifier, private orders: OrdersService,
    private now: () => Date, readonly roadEta?: VerifiedRoadEta) {}

  /** Disabled for real users until admin approves thresholds AND a trusted router is connected. */
  stages(order: any, dispatch: Settings['dispatch']): SosSearchStage[] | null {
    return policyFor(order, dispatch.sosProgressive);
  }

  /** Filter AFTER ordinary eligibility: no missing GPS, no fabricated drive time. */
  async stagedCandidates(order:any, list: Candidate[], ranked: import('../domain/dispatch.ts').Ranked[],
    stage:SosSearchStage|null) {
    if (!stage) return ranked.map(r=>({...r,roadEtaMinutes:null as number|null}));
    const pickup=order.lat==null||order.lng==null?null:{lat:Number(order.lat),lng:Number(order.lng)};
    const matches = await Promise.all(ranked.map(async r=>{
      const p=list.find(c=>c.user_id===r.user_id);
      const performer=p?.lat==null||p?.lng==null?null:{lat:Number(p.lat),lng:Number(p.lng)};
      const eta=await withinStage(stage,pickup,performer,r.distanceKm,
        Number(p?.prep_minutes ?? 0),this.roadEta);
      return eta?{...r,roadEtaMinutes:eta.totalMinutes}:null;
    }));
    return matches.filter((x):x is NonNullable<typeof x>=>x!==null);
  }

  limits(order: any, d: Settings['dispatch']) {
    // Консультация — фиксированная цена, торговаться не о чем
    if (order.service === 'consult') return offerLimits(order.estimate.callOut as number, 1, 1);
    return offerLimits(order.estimate.callOut as number, d.offerFloor, d.offerCeil);
  }

  /** Обычная цена часа для отклика исполнителя: из профиля или по уровню */
  private async hourFor(performerId: string, order: any): Promise<number | null> {
    if (order.service === 'tow' || order.service === 'consult') return null;
    const p = await this.db.one<{ hour_price: number | null }>('select hour_price from performer_profiles where user_id=$1', [performerId]);
    return p?.hour_price ?? order.estimate.hour ?? null;
  }

  async start(orderId: string, exclude: string[] = [], recovery?: { eventId: string; stageIndex: number }) {
    const all = await this.settings.all();
    const loaded = await this.db.one('select * from orders where id=$1', [orderId]);
    if (!loaded || loaded.status !== 'searching') return;
    // Loaded row passed the existence guard. Subsequent conditional UPDATE
    // RETURNING rows are non-null when present.
    let order: NonNullable<typeof loaded> = loaded;
    const stages = this.stages(order,all.dispatch);
    const stageIndex=Number(order.sos_dispatch_stage??0);
    const stage=stages?.[stageIndex]??null;
    // An interrupted expansion must never turn into an ordinary radius search.
    if (recovery && (!stage || !this.roadEta || stageIndex!==recovery.stageIndex)) return;
    if (stages && !stage) return this.finishEmpty(order, all.dispatch);
    const ms=stage?stage.waitSeconds*1000:
      order.is_sos?all.dispatch.sosAuctionSeconds*1000:all.dispatch.auctionMinutes*60_000;
    // Serialize the transition with ringNext's capacity check.
    const claimed=await this.db.tx(async q=>{
      const current=await q.one<any>('select * from orders where id=$1 for update',[orderId]);
      if(!current||current.status!=='searching'||current.auction_until||
         Number(current.sos_dispatch_stage??0)!==stageIndex)return null;
      if(await q.one("select 1 from order_dispatch where order_id=$1 and status='ringing' limit 1",[orderId]))return null;
      const now=this.now(),deadline=new Date(now.getTime()+ms);
      return q.one<any>(
        `update orders set auction_until=$3,auto_pick=$7,dispatch_started_at=coalesce(dispatch_started_at,$4)
          where id=$1 and status='searching' and sos_dispatch_stage=$2
            and auction_until is null
            and ($5::bigint is null or exists (
              select 1 from order_events e
               where e.id=$5::bigint and e.order_id=orders.id and e.type='search_expanded'
                 and e.data->>'wave'=($2::int+1)::text
                 and e.data->'recoveryStage'=$6::jsonb
                 and e.data->'recoveryPolicy'=$8::jsonb
                 and e.id>coalesce((select max(id) from order_events
                   where order_id=orders.id and type in ('retry','performer_dropped')),0)
                 and not exists(select 1 from bids b where b.order_id=orders.id and b.status='active')
            )) returning *`,
        [orderId,stageIndex,deadline,now,recovery?.eventId??null,JSON.stringify(stage),false,JSON.stringify(stages)]);
    });
    if(!claimed)return;
    order=claimed;
    const until=new Date(order.auction_until);
    const kind = performerKindFor(order.service);
    const list = await this.db.query<Candidate>(
      `select p.user_id, p.kind, p.specialties, p.brands, false as is_priority, p.paused, p.line_status, p.verification,
              p.lat, p.lng, p.prep_minutes, u.rating, p.accepts_group, u.status as user_status, p.schedule, p.off_schedule_until, p.extras,
              (select coalesce(-sum(amount),0)::int from ledger_entries l
                where l.performer_id = p.user_id and l.kind in ('cash_commission','cash_commission_paid')) as cash_debt
         from performer_profiles p join users u on u.id = p.user_id
        where p.kind = $1 and p.user_id <> $2
          and not exists (select 1 from performer_time_reservations r where r.performer_id=p.user_id
            and r.status='confirmed' and r.ends_at>$3)
          and not exists (select 1 from orders x where x.performer_id=p.user_id and x.status in ('accepted','en_route','arrived','working','awaiting_confirmation') and not (x.status='awaiting_confirmation' and (
                    x.service='consult' or exists (
                      select 1 from order_unilateral_closures uc
                        where uc.order_id=x.id and uc.status in ('pending_client','disputed')))))`, [kind, order.client_id, this.now()]);
    const already = await this.db.query<{ performer_id: string }>(
      `select performer_id from order_dispatch where order_id=$1 and status in ('declined','missed','bidding','lost')`, [orderId]);
    const ranked = rankCandidates(order as any, list, {
      radiusKm: stage?.radiusKm??all.dispatch.radiusKm,
      maxCandidates: all.dispatch.maxCandidates, cashDebtLimit: all.fees.cashDebtLimit, now: this.now(),
      exclude: new Set([order.created_by, ...exclude, ...already.map((a) => a.performer_id), ...(await this.orders.blockedBy(order.client_id))]),
    });
    const eligible=await this.stagedCandidates(order,list,ranked,stage);
    const invited: typeof eligible = [];
    for (const [i,r] of eligible.entries()) {
      // The performer lock in enlist precedes this order lock. Recheck
      // the exact wave so a cancelled or retried order gets no late rows.
      const sentAt=this.now();
      const notifyUntil=new Date(Math.min(until.getTime(),sentAt.getTime()+all.dispatch.ringSeconds*1000));
      const ok=await this.orders.enlist(r.user_id,
        `with live_order as (
          select id from orders where id=$1 and status='searching'
            and sos_dispatch_stage=$8 and auction_until=$5
            and (is_sos or not auto_pick or auction_until >= $9) for update
        )
        insert into order_dispatch(order_id,performer_id,rank,distance_km,status,ring_until,sent_at,road_eta_minutes,auction_notify_until)
        select id,$2,$3,$4,'bidding',$5,$6,$7,$10 from live_order
        on conflict(order_id,performer_id) ${stage?"do nothing":"do update set status='bidding',ring_until=excluded.ring_until,sent_at=excluded.sent_at,auction_notify_until=excluded.auction_notify_until,priority_notify_pending=false where order_dispatch.status in ('queued','cancelled')"}
        returning id`,
        [orderId,r.user_id,100+i,r.distanceKm,until,sentAt,r.roadEtaMinutes,stageIndex,sentAt,notifyUntil],true);
      if(ok)invited.push(r);
    }
    const current=await this.db.tx(async q=>{
      const live=await q.one(
        "select 1 from orders where id=$1 and status='searching' and sos_dispatch_stage=$2 and auction_until=$3 for update",
        [orderId,stageIndex,until]);
      if(!live)return false;
      await this.orders.event(q,orderId,null,'auction_started',{candidates:invited.length,until,sos:!!order.is_sos,wave:stage?stageIndex+1:null,waves:stages?.length??null});
      return true;
    });
    if(!current)return;
    this.notifier.live(await this.orders.customerRecipientsForOrder(orderId),{type:'order',orderId,status:'searching',auction:true});
    if(!invited.length)return stage?undefined:this.finishEmpty(order,all.dispatch);

    await this.flushPendingAuctionCalls(100,orderId);
  }

  /** Consume the durable marker before transport. Unknown outcomes are not
   * retried; the original short ring deadline never moves on recovery. */
  private async deliverAuctionCall(id:string,sentAt:Date) {
    const all=await this.settings.all();
    const claimed=await this.db.tx(async q=>{
      const pending=await q.one<{order_id:string;performer_id:string}>(
        "select order_id,performer_id from order_dispatch where id=$1 and sent_at=$2 and status='bidding' and auction_notify_until>$3",
        [id,sentAt,this.now()]);
      if(!pending)return null;
      if(!await this.orders.lockEligiblePerformer(q,pending.performer_id,pending.order_id,all.fees.cashDebtLimit))return null;
      if(await this.orders.busyWith(q,pending.performer_id,null)||await this.orders.hasUpcomingReservation(q,pending.performer_id))return null;
      const n=await q.one<{order_id:string;performer_id:string;distance_km:number|null;ring_until:Date;auction_notify_until:Date}>(
        `select d.order_id,d.performer_id,d.distance_km,d.ring_until,d.auction_notify_until
          from order_dispatch d join orders o on o.id=d.order_id
          where d.id=$1 and d.sent_at=$2 and d.status='bidding' and d.auction_notify_until>$3
            and o.status='searching' and o.auction_until=d.ring_until and o.auction_until>$3
            and not exists(select 1 from bids b where b.order_id=d.order_id and b.performer_id=d.performer_id and b.status='active')
          for update of d`,[id,sentAt,this.now()]);
      if(!n)return null;
      await q.query("update order_dispatch set auction_notify_until=null where id=$1",[id]);
      const order=await q.one('select * from orders where id=$1',[n.order_id]);
      if(!order)throw Error('Claimed invitation has no order');
      return {order,n};
    });
    if(!claimed)return;
    const {order,n}=claimed,orderId=n.order_id,until=new Date(n.ring_until),ring=new Date(n.auction_notify_until).toISOString();
    if(!await this.db.one(
      `select 1 from order_dispatch d join orders o on o.id=d.order_id join users u on u.id=d.performer_id
        where d.id=$1 and d.sent_at=$2 and d.status='bidding' and d.ring_until=$3
          and o.status='searching' and o.auction_until=$3 and o.auction_until>$4
          and u.status='active' and u.deleted_at is null and u.roles && array['master','tow','service']::text[]
          and not exists(select 1 from bids b where b.order_id=d.order_id and b.performer_id=d.performer_id and b.status='active')`,
      [id,sentAt,until,this.now()]))return;
    const remainingMs=new Date(ring).getTime()-this.now().getTime();
    if(remainingMs<=0)return;
    const lim=this.limits(order,all.dispatch);
    await this.notifier.notify([n.performer_id], {
      type:'auction', orderId, number:order.number, service:order.service, sos:order.is_sos, problem:order.problem,
      description:order.description, address:order.address, road:order.site?.road??null, destination:order.destination, cargo:order.cargo,
      zone:order.estimate.zoneName, brand:order.brand, distanceKm:n.distance_km,
      usual:lim.usual, floor:lim.floor, ceil:lim.ceil, until:until.toISOString(), ringUntil:ring,
    },{
      kind:'call',
      title:order.service==='consult'?'Консультация по телефону':`${order.is_sos?'SOS · ':''}${order.service==='tow'?'Эвакуатор':'Заявка'} · ${order.estimate.zoneName}`,
      body:`${order.brand??'Грузовик'} · ${order.description??order.problem??''} · ${order.service==='consult'?'консультация':'обычная цена'} ${rub(lim.usual)}`.trim(),
      data:{orderId,ringUntil:ring,auction:'true',price:String(lim.usual)},
      ttlSeconds:Math.max(1,Math.floor(remainingMs/1000)),
    });
  }

  /** Existing or attempted invitations have no pending deadline. */
  async flushPendingAuctionCalls(limit=50,orderId?:string) {
    if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new RangeError('Invalid auction delivery batch');
    const rows=await this.db.query<{id:string;sent_at:Date}>(
      `select d.id,d.sent_at from order_dispatch d join orders o on o.id=d.order_id join users u on u.id=d.performer_id
        where d.status='bidding' and d.sent_at is not null and d.auction_notify_until>$1
          and o.status='searching' and o.auction_until=d.ring_until and o.auction_until>$1
          and u.status='active' and u.deleted_at is null and u.roles && array['master','tow','service']::text[]
          and ($3::uuid is null or d.order_id=$3)
          and not exists(select 1 from bids b where b.order_id=d.order_id and b.performer_id=d.performer_id and b.status='active')
        order by d.auction_notify_until,d.id limit $2`,[this.now(),limit,orderId??null]);
    for(const row of rows)await this.deliverAuctionCall(row.id,row.sent_at);
  }

  /** Отклик исполнителя: price не указана — по обычной цене. Можно поменять, пока клиент не выбрал. */
  async offer(user: AuthUser, orderId: string, price?: number) {
    const all = await this.settings.all();
    const order = await this.db.one('select * from orders where id=$1', [orderId]);
    if (!order) throw notFound();
    if (order.status !== 'searching') throw conflict('too_late', 'Клиент уже выбрал исполнителя');
    const d = await this.db.one(`select * from order_dispatch where order_id=$1 and performer_id=$2 and status='bidding'`, [orderId, user.id]);
    if (!d) throw forbidden('Эта заявка вам не предлагалась');
    if (order.auction_until && new Date(order.auction_until) < this.now() && order.auto_pick && !order.is_sos) {
      throw conflict('auction_closed', 'Приём откликов закончился');
    }
    if (await this.orders.busyWith(this.db, user.id, orderId)) throw conflict('busy', 'Сначала закройте текущую заявку');
    const prof0 = await this.db.one<{ line_status: string; paused: boolean }>('select line_status, paused from performer_profiles where user_id=$1', [user.id]);
    if (!prof0 || prof0.paused || prof0.line_status === 'offline') throw conflict('offline', 'Выйдите на линию, чтобы откликаться');
    const lim = this.limits(order, all.dispatch);
    const p = price ?? lim.usual;
    if (!Number.isInteger(p) || p < lim.floor || p > lim.ceil) {
      throw bad('price_out_of_corridor', `Цена для этой заявки — от ${rub(lim.floor)} до ${rub(lim.ceil)}`);
    }
    const prof = await this.db.one<{ prep_minutes: number }>('select prep_minutes from performer_profiles where user_id=$1', [user.id]);
    const speed = order.service === 'tow' ? all.dispatch.towSpeedKmh : all.dispatch.citySpeedKmh;
    const eta = d.road_eta_minutes == null
      ? etaMinutes(d.distance_km == null ? null : Number(d.distance_km), prof?.prep_minutes ?? 0, speed)
      : Number(d.road_eta_minutes);
    const hour = await this.hourFor(user.id, order);
    const o = await this.db.tx(async (q) => {
      // Та же блокировка, что при выборе: занятый или ушедший с линии в этот миг не откликнется
      if(!await this.orders.lockEligiblePerformer(q,user.id,orderId,all.fees.cashDebtLimit))
        throw conflict('performer_ineligible','Предложение больше недоступно — обновите список');
      if (await this.orders.busyWith(q, user.id, null)) {
        throw conflict('busy', 'Вы заняты или не на линии');
      }
      if (await this.orders.hasUpcomingReservation(q, user.id))
        throw conflict('performer_reserved', 'У вас есть подтверждённая запись. Новый выезд пока нельзя принять.');
      // Serialize with the expansion/termination decision; the preflight
      // invitation may belong to a superseded wave.
      const current=await q.one<any>('select status,auction_until,auto_pick,is_sos,sos_dispatch_stage from orders where id=$1 for update',[orderId]);
      if(!current||current.status!=='searching'||!current.auction_until||
         Number(current.sos_dispatch_stage??0)!==Number(order.sos_dispatch_stage??0)||
         new Date(current.auction_until).getTime()!==new Date(order.auction_until).getTime())
        throw conflict('too_late','Поиск изменился — обновите список');
      if(current.auto_pick&&!current.is_sos&&new Date(current.auction_until)<this.now())
        throw conflict('auction_closed','Приём откликов закончился');
      const still=await q.one("select 1 from order_dispatch where order_id=$1 and performer_id=$2 and status='bidding' and ring_until is not distinct from $3",[orderId,user.id,d.ring_until]);
      if(!still)throw conflict('too_late','Предложение больше недоступно');
      return q.one(
        `insert into bids(order_id, performer_id, price, hour_price, eta_minutes) values ($1,$2,$3,$4,$5)
         on conflict (order_id, performer_id) do update set price=excluded.price, hour_price=excluded.hour_price,
           eta_minutes=excluded.eta_minutes, status='active', updated_at=now()
         returning *`, [orderId, user.id, p, hour, eta]);
    });
    await this.orders.event(this.db, orderId, user.id, 'offer', { price: p, eta });
    const diff = Math.round((p / lim.usual - 1) * 100);
    await this.notifier.notify(await this.orders.customerRecipientsForOrder(orderId), { type: 'order', orderId, status: 'searching', offers: true },
      { kind: 'normal', title: 'Новый отклик', body: `${user.name ?? 'Исполнитель'}: ${rub(p)}${diff ? ` (${diff > 0 ? '+' : ''}${diff}%)` : ''}, подача ~${eta} мин`, data: { orderId } });
    return o;
  }

  async withdraw(user: AuthUser, orderId: string) {
    await this.db.query(`update bids set status='withdrawn', updated_at=now() where order_id=$1 and performer_id=$2 and status='active'`, [orderId, user.id]);
    await this.db.query(`update order_dispatch set status='declined', responded_at=$3 where order_id=$1 and performer_id=$2 and status='bidding'`, [orderId, user.id, this.now()]);
    const o = await this.db.one('select client_id, created_by from orders where id=$1', [orderId]);
    if (o) this.notifier.live(await this.orders.customerRecipientsForOrder(orderId), { type: 'order', orderId, status: 'searching', offers: true });
    return { ok: true };
  }

  /** Список откликов: клиенту — все, исполнителю — только свой */
  async list(user: AuthUser, orderId: string, sort: Sort = 'recommended') {
    const o = await this.orders.mustSee(user, orderId);
    const all = await this.settings.all();
    const actor = this.orders.actorOf(user, o);
    const rows = await this.rows(orderId, o.brand, actor ? null : user.id);
    const lim = this.limits(o, all.dispatch);
    // «Мои мастера»: избранные клиента — первыми в «Рекомендуем»
    const favs = new Set((await this.db.query<{ performer_id: string }>(`select performer_id from client_prefs where client_id=$1 and pref='fav'`, [o.client_id])).map((r) => r.performer_id));
    let sorted = sortOffers(rows, sort, lim, all.dispatch.weights).map((r: any) => ({ ...r, favorite: favs.has(r.performer_id), diffPct: Math.round((r.price / lim.usual - 1) * 100) }));
    if (sort === 'recommended') sorted = [...sorted.filter((r) => r.favorite), ...sorted.filter((r) => !r.favorite)];
    return { limits: lim, until: o.auction_until, autoPick: !!o.auto_pick && !o.is_sos, sort, offers: sorted };
  }

  private async rows(orderId: string, brand: string | null, onlyPerformer: string | null) {
    const rows = await this.db.query(
      `select f.id, f.performer_id, f.price, f.hour_price, f.eta_minutes, f.status,
              u.name, u.rating::float as rating, u.rating_count, p.car, p.brands, p.tier, p.extras, d.distance_km::float as distance_km, d.road_eta_minutes,
              (select count(*)::int from orders c where c.performer_id=f.performer_id and c.status='completed') as completed
         from bids f join users u on u.id=f.performer_id left join performer_profiles p on p.user_id=f.performer_id
         left join order_dispatch d on d.order_id=f.order_id and d.performer_id=f.performer_id
        where f.order_id=$1 and f.status in ('active','chosen') ${onlyPerformer ? 'and f.performer_id=$2' : ''}`,
      onlyPerformer ? [orderId, onlyPerformer] : [orderId]);
    return rows.map((r: any) => ({ ...r, brand_level: brand ? r.brands?.[brand] ?? 'good' : null, brands: undefined }));
  }

  /** Клиент (или система для SOS) выбирает отклик — исполнитель назначен, цена выезда зафиксирована */
  async choose(user: AuthUser | null, orderId: string, offerId: string, reviewed?:ReviewedOffer) {
    const all=await this.settings.all();
    const pre = await this.db.one('select o.client_id, o.created_by, o.is_sos, b.performer_id from orders o join bids b on b.order_id=o.id where o.id=$1 and b.id=$2', [orderId, offerId]);
    if (!pre) throw notFound('Отклик не найден');
    if (!user && pre.is_sos) throw conflict('sos_client_choice_required','В SOS исполнитель выбирается клиентом');
    if (user) {
      const visible = await this.orders.mustSee(user, orderId);
      if (this.orders.actorOf(user, visible) !== 'client')
        throw forbidden('Только действующий клиент или водитель может выбрать отклик');
    }
    // Исполнитель мог только что взять другую заявку — его отклик здесь больше не действует
    const reserved = await this.orders.hasUpcomingReservation(this.db, pre.performer_id);
    if (reserved || await this.orders.busyWith(this.db, pre.performer_id, orderId)) {
      await this.db.query(`update bids set status='withdrawn', updated_at=now() where id=$1 and status='active'`, [offerId]);
      this.notifier.live(await this.orders.customerRecipientsForOrder(orderId), { type: 'order', orderId, status: 'searching', offers: true });
      if (reserved) throw conflict('performer_reserved', 'У исполнителя есть подтверждённая запись — выберите другого');
      throw conflict('performer_busy', 'Этот исполнитель только что взял другую заявку — выберите другого');
    }

    const res = await this.db.tx(async (q) => {
      // Check authorization again in the write transaction. Lock the active
      // driver vehicle (FOR SHARE) so a concurrent revoke cannot commit before
      // the acceptance. Creator UUID alone never authorizes a fleet order.
      if (user) {
        const row = await q.one<{client_id:string;created_by:string;vehicle_id:string|null}>(
          'select client_id,created_by,vehicle_id from orders where id=$1', [orderId]);
        if (!row) throw notFound('Заявка не найдена');
        if (row.client_id !== user.id) {
          if (row.created_by !== user.id) throw forbidden();
          const live = await q.one<{ok:number}>(`select 1 as ok from users u
            join vehicles v on v.owner_id=u.owner_id and v.driver_id=u.id
            where u.id=$1 and 'driver'=any(u.roles) and u.owner_id=$2
              and ($3::uuid is null or v.id=$3)
            limit 1 for share of v`, [user.id, row.client_id, row.vehicle_id]);
          if (!live) throw forbidden('Водитель больше не закреплён за машиной этой заявки');
        }
      }
      // Сначала занимаем заявку: из двух одновременных выборов пройдёт только один
      // Блокируем исполнителя: выборы одного и того же человека в разных заявках идут строго по очереди
      if(!await this.orders.lockEligiblePerformer(q,pre.performer_id,orderId,all.fees.cashDebtLimit)){
        // Commit withdrawal rather than throwing inside this transaction.
        // Do not change an already chosen/lost bid or another order.
        const current=await q.one("select id from orders where id=$1 and status='searching' for update",[orderId]);
        if(!current)throw conflict('too_late','Исполнитель уже выбран или поиск завершён');
        const withdrawn=await q.one("update bids set status='withdrawn',updated_at=now() where id=$1 and order_id=$2 and status='active' returning id",[offerId,orderId]);
        if(!withdrawn)throw conflict('offer_gone','Этот отклик уже недоступен');
        return {eligible:false as const};
      }
      if (await this.orders.hasUpcomingReservation(q, pre.performer_id))
        throw conflict('performer_reserved', 'У исполнителя есть подтверждённая запись — выберите другого');
      // Bid updates acquire the performer and then order lock in this same
      // order. Hold the bid row too, so withdrawal cannot race confirmation.
      if (reviewed && !await q.one(`select id from orders where id=$1 and status='searching' for update`,[orderId]))
        throw conflict('too_late','Исполнитель уже выбран или поиск завершён');
      const f0 = await q.one(reviewed
        ? `select * from bids where id=$1 and order_id=$2 and status='active' for update`
        : `select * from bids where id=$1 and order_id=$2 and status='active'`, [offerId, orderId]);
      if (!f0) throw conflict('offer_gone', 'Этот отклик уже недоступен');
      if(reviewed && (f0.price!==reviewed.price || f0.hour_price!==reviewed.hourPrice || f0.eta_minutes!==reviewed.etaMinutes))
        throw conflict('offer_terms_changed','Условия отклика изменились. Проверьте цену и время подачи заново.');
      if(reviewed?.extras){
        const profile=await q.one<{extras:Record<string,unknown>|null}>(`select extras from performer_profiles where user_id=$1 for update`,[f0.performer_id]);
        const fields=['prepay','weekendPct','nightPct','waitRate'] as const;
        if(!profile||fields.some(field=>(profile.extras?.[field]??null)!==reviewed.extras![field]))
          throw conflict('offer_terms_changed','Дополнительные условия отклика изменились. Проверьте их заново.');
      }
      const upd = await q.one(
        `update orders set status='accepted', performer_id=$2, accepted_at=$3, call_out_amount=$4,
            estimate = jsonb_set(estimate, '{hour}', coalesce(to_jsonb($5::int), estimate->'hour'))
          where id=$1 and status='searching' returning *`,
        [orderId, f0.performer_id, this.now(), f0.price, f0.hour_price]);
      if (!upd) throw conflict('too_late', 'Исполнитель уже выбран');
      if (await this.orders.busyWith(q, f0.performer_id, orderId)) throw conflict('performer_busy', 'Этот исполнитель только что взял другую заявку');
      const f = (await q.one(`update bids set status='chosen', updated_at=now() where id=$1 returning *`, [offerId]))!;
      await q.query(`update bids set status='lost', updated_at=now() where order_id=$1 and id<>$2 and status='active'`, [orderId, offerId]);
      await q.query(`update order_dispatch set status = case when performer_id=$2 then 'accepted' else 'lost' end, responded_at=$3
                      where order_id=$1 and status in ('bidding','queued','ringing')`, [orderId, f.performer_id, this.now()]);
      await q.query(`update performer_profiles set line_status='on_job' where user_id=$1`, [f.performer_id]);
      await this.orders.event(q, orderId, user?.id ?? null, user ? 'offer_chosen' : 'offer_autopicked', { offerId, price: f.price, eta: f.eta_minutes });
      const losers = await q.query<{ performer_id: string }>(`select performer_id from order_dispatch where order_id=$1 and status='lost'`, [orderId]);
      const released = await this.orders.release(q, f.performer_id, orderId);
      return { eligible:true as const,o: upd, f, losers: losers.map((l) => l.performer_id), released };
    });
    if(!res.eligible){
      this.notifier.live(await this.orders.customerRecipientsForOrder(orderId),{type:'order',orderId,status:'searching',offers:true});
      throw conflict('performer_ineligible','Исполнитель больше недоступен — выберите другого');
    }
    await this.orders.afterRelease(res.released);
    await this.notifier.notify([res.f.performer_id], { type: 'order', orderId, status: 'accepted' },
      { kind: 'normal', title: 'Клиент выбрал вас', body: res.o.service === 'consult' ? `Консультация №${res.o.number}: свяжитесь с клиентом` : `Заявка №${res.o.number}: выезд ${rub(res.f.price)}, подача ~${res.f.eta_minutes} мин`, data: { orderId } });
    this.notifier.live(res.losers, { type: 'order', orderId, status: 'lost' });
    if (!user) {
      await this.notifier.notify(await this.orders.customerRecipientsForOrder(orderId), { type: 'order', orderId, status: 'accepted' },
        { kind: 'normal', title: 'Исполнитель назначен', body: res.o.service === 'consult' ? 'Мастер на связи — он позвонит или напишет в чат' : `Выбрали лучшего из откликов: выезд ${rub(res.f.price)}, подача ~${res.f.eta_minutes} мин`, data: { orderId } });
    }
    await this.orders.systemMessage(orderId, res.o.service === 'consult'
      ? `Мастер на связи: консультация ${rub(res.f.price)}. Он позвонит через TrakSOS или напишет здесь.`
      : `Исполнитель выбран: выезд ${rub(res.f.price)}, подача ~${res.f.eta_minutes} мин. Чат открыт.`);
    return user ? this.orders.view(user, orderId) : null;
  }

  async open(user: AuthUser) {
    const all = await this.settings.all();
    const rows = await this.db.query(
      `select o.id as order_id, o.number, o.service, o.address, o.destination, o.cargo, o.brand, o.description, o.problem,
              o.estimate, o.auction_until, o.is_sos, (o.auto_pick and not o.is_sos) as auto_pick, d.distance_km::float as distance_km, f.price as my_price
         from order_dispatch d join orders o on o.id=d.order_id
         join users u on u.id=d.performer_id
         left join bids f on f.order_id=o.id and f.performer_id=d.performer_id and f.status='active'
        where d.performer_id=$1 and d.status='bidding' and o.status='searching'
          and o.auction_until is not null and (o.auction_until > $2 or o.is_sos or not o.auto_pick)
          and u.status='active' and u.deleted_at is null
          and u.roles && array['master','tow','service']::text[]
        order by o.is_sos desc, o.created_at desc,o.id`, [user.id, this.now()]);
    return rows.map((r: any) => ({ ...r, limits: this.limits(r, all.dispatch) }));
  }

  /** Resume only a committed, explicitly marked expansion without a deadline. */
  async resumeExpandedWaves(limit=50) {
    if (!Number.isSafeInteger(limit)||limit<1||limit>100) throw new RangeError('Invalid recovery batch');
    if (!this.roadEta) return;
    const all=await this.settings.all();
    if (!all.dispatch.sosProgressive?.enabled) return;
    const rows=await this.db.query<{id:string;eventId:string;stageIndex:number}>(
      `select o.id,e.id::text as "eventId",o.sos_dispatch_stage as "stageIndex"
         from orders o join lateral (
           select id,data from order_events where order_id=o.id and type='search_expanded'
            and id>coalesce((select max(id) from order_events
              where order_id=o.id and type in ('retry','performer_dropped')),0)
            order by id desc limit 1
         ) e on true
        where o.status='searching' and o.is_sos and o.service<>'consult'
          and o.sos_dispatch_stage>0 and o.auction_until is null
          and e.data->>'wave'=(o.sos_dispatch_stage+1)::text
          and e.data->'recoveryStage'=($2::jsonb -> o.sos_dispatch_stage::int)
          and e.data->'recoveryPolicy'=$2::jsonb
          and not exists(select 1 from bids b where b.order_id=o.id and b.status='active')
        order by e.id limit $1`,[limit,JSON.stringify(all.dispatch.sosProgressive.stages)]);
    for (const row of rows) await this.start(row.id,[],{eventId:row.eventId,stageIndex:Number(row.stageIndex)});
  }

  /** Завершаем или расширяем пустой поиск. Отклики SOS остаются на выбор клиента. */
  async tick() {
    await this.resumeExpandedWaves();
    await this.flushPendingAuctionCalls();
    const all = await this.settings.all();
    const due = await this.db.query(
      `select o.* from orders o where o.status='searching' and o.auction_until < $1
          and ((o.auto_pick and not o.is_sos) or not exists (select 1 from bids f where f.order_id=o.id and f.status='active'))`, [this.now()]);
    let n = 0;
    for (const o of due) {
      const rows = await this.rows(o.id, o.brand, null);
      const active = rows.filter((r: any) => r.status === 'active');
      if (!active.length) {
        const stages=this.stages(o,all.dispatch);
        const index=Number(o.sos_dispatch_stage??0);
        if (stages && index+1 < stages.length) {
          // Atomic compare-and-set: concurrent timers advance a wave once.
          // A cancelled order or another tick must never restart dispatch.
          const event=await this.db.tx(async q=>{
            // Take the same order lock as offer() before a separate fresh
            // statement reads bids. A single UPDATE subquery may have an
            // older snapshot if it waited on an uncommitted offer.
            const locked=await q.one<{id:string}>(
              `select id from orders where id=$1 and status='searching' and sos_dispatch_stage=$2
                 and auction_until=$4 and auction_until<=$3 for update`,[o.id,index,this.now(),o.auction_until]);
            if(!locked||await q.one("select 1 from bids where order_id=$1 and status='active' limit 1",[o.id]))return null;
            const next=await q.one<{id:string}>(
              "update orders set sos_dispatch_stage=sos_dispatch_stage+1,auction_until=null where id=$1 returning id",[o.id]);
            if (!next) return null;
            const recorded=await q.one<{id:string}>(
              "insert into order_events(order_id,actor_id,type,data) values($1,null,'search_expanded',$2::jsonb) returning id::text as id",
              [o.id,JSON.stringify({wave:index+2,waves:stages.length,maxRoadEtaMinutes:stages[index+1].maxRoadEtaMinutes,
                recoveryStage:stages[index+1],recoveryPolicy:stages})]);
            if (!recorded) throw new Error('Search expansion event was not persisted');
            return recorded;
          });
          if (event) {
            await this.start(o.id,[],{eventId:event.id,stageIndex:index+1});
            n++;
          }
        } else {
          await this.finishEmpty(o, all.dispatch);
          n++;
        }
        continue;
      }
      if (o.auto_pick && !o.is_sos) {
        const best = sortOffers(active, 'recommended', this.limits(o, all.dispatch), all.dispatch.weights)[0];
        await this.choose(null, o.id, best.id).catch(() => {});
        n++;
      }
    }
    return n;
  }

  /**
   * Turn persisted terminal events into one durable inbox notification per
   * recipient. Lock intents until the insert and acknowledgement COMMIT, so
   * concurrent servers and retries cannot duplicate a stored notification.
   * A push or WebSocket failure never removes the customer's stored inbox row.
   */
  async flushPendingNoPerformerAlerts(limit = 50): Promise<number> {
    const delivered = await this.db.tx(async q => {
      const rows = await q.query<{
        eventId: string; userId: string; orderId: string;
        status: string; latestEventId: string | null; stillRecipient: boolean;
      }>(`select a.event_id::text as "eventId",a.user_id as "userId",
                   a.order_id as "orderId",o.status,
                   -- A previously enqueued alert is not a permanent right:
                   -- only the owning client or the currently assigned creator
                   -- may receive the private order notification.
                   (a.user_id=o.client_id or
                      (a.user_id=o.created_by and exists (
                        select 1 from users u join vehicles v
                          on v.owner_id=u.owner_id and v.driver_id=u.id
                        where u.id=a.user_id and 'driver'=any(u.roles)
                          and u.owner_id=o.client_id
                          and (o.vehicle_id is null or v.id=o.vehicle_id)
                      ))) as "stillRecipient",
                   (select max(e.id)::text from order_events e
                     where e.order_id=a.order_id and e.type='no_performer') as "latestEventId"
            from order_no_performer_alerts a
            join orders o on o.id=a.order_id
           where a.handled_at is null
           order by a.created_at,a.event_id
           limit $1
           for update of a,o skip locked`,[Math.min(100,Math.max(1,limit))]);
      const stored: {eventId:string;userId:string;orderId:string}[] = [];
      for (const row of rows) {
        // A retry can start a new search before this background attempt.
        // Never notify the requester about a superseded terminal search.
        const current = row.status === 'no_performer' &&
          row.latestEventId === row.eventId && row.stillRecipient === true;
        // The durable intent may be older than an account block, deletion or
        // fleet reassignment. Recheck the live recipient on this transaction's
        // connection, with the order already locked by the batch query.
        const liveUser = current ? await q.one<{ id: string }>(
          "select id from users where id=$1 and status='active' and deleted_at is null for share",
          [row.userId]) : null;
        const liveRecipient = liveUser ? await q.one<{ id: string }>(
          `select u.id from orders o join users u on u.id=$2
             where o.id=$1 and u.id=o.client_id
             union all
             select u.id from orders o join users u on u.id=$2
             where o.id=$1 and u.id=o.created_by and u.id<>o.client_id
               and 'driver'=any(u.roles) and u.owner_id=o.client_id
               and exists(select 1 from vehicles v where v.owner_id=u.owner_id
                 and v.driver_id=u.id and (o.vehicle_id is null or v.id=o.vehicle_id)
                 for share of v)`,
          [row.orderId,row.userId]) : null;
        const eligible = current && !!liveRecipient;
        if (eligible) {
          const data = JSON.stringify({
            orderId: row.orderId, terminalEventId: row.eventId,
          });
          await q.query(
            `insert into notifications(user_id,kind,title,body,data)
               values ($1,'order',$2,$3,$4::jsonb)`,
            [row.userId,'Поиск исполнителя завершён',
              'Поиск завершён без подтверждённого исполнителя. Откройте заявку, чтобы повторить поиск или обратиться в поддержку.',
              data]);
          stored.push({eventId:row.eventId,userId:row.userId,orderId:row.orderId});
        }
        await q.query(
          `update order_no_performer_alerts
              set handled_at=now(),outcome=$3
            where event_id=$1::bigint and user_id=$2`,
          [row.eventId,row.userId,eligible?'stored':'obsolete']);
      }
      return stored;
    });
    // At least the in-app notification is durable even if the process stops
    // between COMMIT and push. Push delivery itself is best effort.
    for (const item of delivered) {
      await this.notifier.deliverStored([item.userId],
        {type:'order',orderId:item.orderId,status:'no_performer'},
        {kind:'normal',title:'Поиск исполнителя завершён',
          body:'Поиск завершён без подтверждённого исполнителя. Откройте заявку, чтобы повторить поиск или обратиться в поддержку.',
          data:{orderId:item.orderId}})
        .catch(err=>console.warn('[no-performer delivery]',(err as Error).message));
    }
    return delivered.length;
  }

  private async finishEmpty(order: any, dispatch: Settings['dispatch']) {
    // The requester can poll as soon as the status changes. Publish the status
    // and its immutable explanation in the same commit.
    const finished = await this.db.tx(async (q) => {
      const locked=await q.one('select id from orders where id=$1 and status=\'searching\' and auction_until is not distinct from $2 and sos_dispatch_stage=$3 for update',[order.id,order.auction_until??null,Number(order.sos_dispatch_stage??0)]);
      if(!locked||await q.one("select 1 from bids where order_id=$1 and status='active' limit 1",[order.id]))return false;
      const r=await q.query("update orders set status='no_performer' where id=$1 and status='searching' returning id",[order.id]);
      if (!r.length) return false;
      await q.query(`update order_dispatch set status='missed' where order_id=$1 and status='bidding'`, [order.id]);
      // Snapshot ONLY the current search attempt: after an accepted worker
      // drops out, the old invitation and accepted offer belong to the
      // previous search. A replacement with zero offers must not be labelled
      // "offers withdrawn" because of that old bid.
      // Never infer a missing partner from no_performer status alone.
      let absenceReason: NoPerformerReason = 'unknown';
      await q.query('savepoint classify_absence');
      try {
        const evidence = await q.one<{ invited: boolean; hadOffer: boolean }>(
          `select
            exists(select 1 from order_events e where e.order_id=$1
               and e.id>coalesce((select max(id) from order_events
                                   where order_id=$1 and type in ('retry','performer_dropped')),0)
               and (e.type='ringing' or
                    (e.type='auction_started' and
                     coalesce(nullif(e.data->>'candidates','')::numeric,0)>0))) as invited,
            exists(select 1 from order_events e where e.order_id=$1
               and e.type='offer'
               and e.id>coalesce((select max(id) from order_events
                                   where order_id=$1 and type in ('retry','performer_dropped')),0)) as "hadOffer"`,
          [order.id]);
        const profiles = await q.query<PartnerPresence>(
          `select p.kind,p.specialties,u.status as user_status,p.verification,
                  p.line_status,p.paused,p.extras,p.lat,p.lng
             from performer_profiles p join users u on u.id=p.user_id
            where p.kind=$1`, [performerKindFor(order.service)]);
        absenceReason = classifyNoPerformerReason({
          service: order.service, verifiedOnly: !!order.verified_only,
          lat: order.lat ?? null, lng: order.lng ?? null,
          radiusKm: dispatch.radiusKm, invited: !!evidence?.invited,
          hadOffer: !!evidence?.hadOffer, profiles
        });
      } catch (err) {
        // Explanatory copy must never block the terminal order status, payment,
        // immutable event or customer notification.
        await q.query('rollback to savepoint classify_absence');
        console.error('[no-performer-classification]', err);
      }
      const terminal = await q.one<{id:string}>(
        `insert into order_events(order_id,actor_id,type,data)
           values ($1,null,'no_performer',$2::jsonb) returning id::text as id`,
        [order.id,JSON.stringify({auction:true,absenceReason})]);
      if (!terminal) throw new Error('Terminal search event was not persisted');
      // The notification intent survives a later outage in notifications
      // independently of the order status, without storing personal data.
      await q.query(
        `insert into order_no_performer_alerts(event_id,user_id,order_id)
           select $1::bigint,recipient.user_id,$2::uuid
             from (select distinct unnest($3::uuid[]) as user_id) recipient
            where recipient.user_id is not null
           on conflict (event_id,user_id) do nothing`,
        [terminal.id,order.id,[order.client_id,order.created_by].filter(Boolean)]);
      return true;
    });
    if (!finished) return;
    // Try immediate delivery for a responsive UI. If notification storage
    // is down, the scheduled drain retries the persisted intent after recovery.
    await this.flushPendingNoPerformerAlerts()
      .catch((err) => console.warn('[no-performer notify pending]', (err as Error).message));
  }
}
