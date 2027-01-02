import { createHash } from 'node:crypto';
import type { Db, Queryable } from '../db/index.ts';
import type { SettingsService } from './settings.ts';
import type { Notifier } from './notify.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';
import { estimate, isNight, billWork, type Tier, type Extra } from '../domain/pricing.ts';
import { assertRegionalTariff, CoverageError, type ServiceRegion } from '../domain/regionalCoverage.ts';
import { rankCandidates, performerKindFor, type Candidate } from '../domain/dispatch.ts';
import { transition, canDo, statusLabels, type Action, type Actor, type OrderStatus } from '../domain/orderState.ts';
import { cancelStage, cancelSplit, cappedPct, commissionPct } from '../domain/money.ts';
import { legacyCashFixtureEnabled } from '../domain/paymentPolicy.ts';
import { slot } from '../domain/schedule.ts';
import { rub } from '../util.ts';
import {currentChatPeople,redactChatSystemBody} from '../domain/chatVisibility.ts';
import type { AuctionService } from './auction.ts';
import type { OrderContinuationService } from './orderContinuation.ts';
const SERVICE_TITLE: Record<string, string> = { consult: 'Консультация', electric: 'Электрик', air: 'Пневматика', autonomy: 'Автономка', tyre: 'Шиномонтаж', hydraulics: 'Гидравлика', diag: 'Диагност', ecu: 'Блоки управления', tow: 'Эвакуатор' };

export interface CreateOrderInput {
  service: string;
  isSos?: boolean;
  problem?: string;
  description?: string;
  address?: string;
  lat?: number;
  lng?: number;
  zoneId: string;
  regionId?: ServiceRegion;
  city?: string;
  tier?: Tier;
  vehicleId?: string;
  garageTrailerId?: string;
  brand?: string;
  model?: string;
  year?: number;
  groupTrip?: boolean;
  night?: boolean;
  paymentMethod?: 'cash' | 'online' | 'invoice';
  /** Цена консультации в копейках, которую клиент видел перед отправкой. */
  expectedConsultPrice?: number;
  destination?: string;
  cargo?: 'tractor' | 'semitrailer' | 'coupling' | 'truck12' | 'bus' | 'special';
  loaded?: 'empty' | 'loaded' | 'adr';
  driverOnSite?: boolean;
  /** Условия на месте: тип места, пропуск, кто встретит, что с машиной, когда */
  site?: { place?: string; pass?: string; meet?: string; state?: string; when?: string; time?: string;
    road?: { highway?: string; km?: number; direction?: string; side?: 'left' | 'right' | 'unknown' } };
  /** Выезд после консультации: подсказка мастера переходит в заявку, клиенту — скидка */
  fromConsult?: string;
  /** Следующий самостоятельный этап того же обращения. */
  continueFrom?: string;
  /** A separate tow alongside the accepted master's visit; owner explicitly acknowledges the second call-out. */
  parallelWith?: string;
  parallelConsent?: boolean;
  parallelCallOut?: number;
  recommendationId?: string;
  preferredPerformerId?: string;
  verifiedOnly?: boolean;
}

/** Подсказка мастера после консультации */
export interface ConsultHint { hints: string[]; confidence: 'sure' | 'likely' | 'guess'; note?: string }

/** Хуки оплаты — реализует PaymentsService. Пока оплата выключена, работают как заглушки. */
export interface PaymentHooks {
  onCreated(order: any): Promise<{ confirmationUrl?: string; holdRequired: boolean }>;
  onConfirmed(order: any, q: Queryable): Promise<void>;
  processCaptureForOrder(orderId: string): Promise<string | null>;
  processWorkPaymentForOrder(orderId: string): Promise<string | null>;
  processCancellationForOrder(orderId: string): Promise<string | null>;
  onCancelled(order: any, stage: string, q: Queryable): Promise<void>;
  assertMethodAllowed(method: string): Promise<void>;
}

const SERVICES = ['electric', 'diag', 'air', 'autonomy', 'tyre', 'hydraulics', 'tow', 'consult', 'ecu'];
const CONSULT_DISCOUNT = 'Скидка после консультации';

// Keep the server's request fingerprint consistent with web/src/api.ts.
// JSON object property order is not part of an order's meaning. Arrays still
// preserve order; undefined/JSON-only values are normalized as on the wire.
function canonicalOrderRequest(body: CreateOrderInput): string {
  const normalized = JSON.parse(JSON.stringify(body));
  const sort = (value: any): any => {
    if (Array.isArray(value)) return value.map(sort);
    if (value !== null && typeof value === 'object') {
      const output: Record<string, unknown> = {};
      for (const key of Object.keys(value).sort()) output[key] = sort(value[key]);
      return output;
    }
    return value;
  };
  return JSON.stringify(sort(normalized));
}

export class OrdersService {
  onDispute: ((p: { userId: string; orderId: string; text: string; targetId: string | null; title: string }) => Promise<unknown>) | null = null;
  /** Реферальные баллы: гашение сбора/комиссии и начисления пригласившим */
  referral: import('./referral.ts').ReferralService | null = null;
  ops: import('./ops.ts').OpsService | null = null;
  payments!: PaymentHooks;
  auction!: AuctionService;
  continuations!: OrderContinuationService;

  constructor(private db: Db, private settings: SettingsService, private notifier: Notifier, private now: () => Date = () => new Date()) {}

  /** Same eligibility for a client preview and for the final locked checkout. */
  private async consultationDiscount(q: Queryable, c: any, pricing: { backHours: number; backDiscount: number }) {
    const ref = c.completed_at ?? c.accepted_at;
    if (!ref || !['completed', 'awaiting_confirmation'].includes(c.status)) return 0;
    const age = this.now().getTime() - new Date(ref).getTime();
    if (!Number.isFinite(age) || age > pricing.backHours * 3600_000) return 0;
    const used = await q.one(
      "select 1 from orders where consult_of=$1 and discount_reason=$2 and status<>'cancelled' limit 1",
      [c.id, CONSULT_DISCOUNT]);
    return used ? 0 : pricing.backDiscount;
  }

  // Создание ---------------------------------------------------------------

  async create(user: AuthUser, i: CreateOrderInput, idempotencyKey?: string) {
    if (!SERVICES.includes(i.service)) throw bad('bad_service', 'Неизвестная услуга');
    // The existing checkout is immediate dispatch, not a deferred order.
    // Fail closed before INSERT, fleet approval, payment or dispatch, even
    // for a direct API client or restored draft. Consult ignores site data.
    if (i.service !== 'consult' && (i.site?.when === 'today' || i.site?.when === 'tomorrow' || !!i.site?.time?.trim()))
      throw conflict('planned_order_not_ready', 'Запись на время пока недоступна. Для немедленного вызова выберите «Сейчас» и очистите желаемое время.');
    // The old auction-based 'ecu' type had a roadside tariff. ECU workshops
    // cannot be assigned/charged using that contract; use free handoffs.
    if(i.service==='ecu')throw bad('ecu_station_only',
      'Ремонт ЭБУ — стационарная услуга. Передайте техническое заключение из заявки специалисту ЭБУ.');
    const requestKey = idempotencyKey?.trim() || null;
    if (requestKey && !/^[A-Za-z0-9._:-]{8,100}$/.test(requestKey))
      throw bad('bad_idempotency_key', 'Недопустимый ключ повторной заявки');
    const requestHash = requestKey
      ? createHash('sha256').update(canonicalOrderRequest(i)).digest('hex') : null;
    // Orders created before canonicalization retain the original JSON hash.
    // An exact replay of that legacy request must continue to work.
    const legacyRequestHash = requestKey
      ? createHash('sha256').update(JSON.stringify(i)).digest('hex') : null;
    const reuse = async (existing: { id: string; create_request_hash: string | null }) => {
      if (!requestHash || (existing.create_request_hash !== requestHash &&
          existing.create_request_hash !== legacyRequestHash))
        throw conflict('idempotency_conflict',
          'Для изменённой заявки требуется новый ключ отправки');
      const pay = await this.db.one<{ confirmation_url: string | null }>(
        "select confirmation_url from payments where order_id=$1 and kind='call_out'", [existing.id]);
      return { order: await this.view(user, existing.id),
        confirmationUrl: pay?.confirmation_url ?? null };
    };
    if (requestKey) {
      const previous = await this.db.one<{id:string;create_request_hash:string|null}>(
        'select id,create_request_hash from orders where created_by=$1 and create_request_key=$2',
        [user.id,requestKey]);
      if (previous) return reuse(previous);
    }
    const isConsult = i.service === 'consult';
    // Another server may have changed the tariff within the local cache window.
    // Exact replays already returned the original order above.
    const all = await this.settings.all(isConsult && i.expectedConsultPrice !== undefined ? this.db : undefined);
    const method = i.paymentMethod ?? (legacyCashFixtureEnabled() ? 'cash' : 'online');
    await this.payments.assertMethodAllowed(method);

    const clientId = user.owner_id ?? user.id;
    if (user.owner_id) {
      // Stale membership alone may not charge an employer's fleet, even SOS.
      const current = await this.db.one<{ok:number}>(`select 1 as ok from users u
        join vehicles v on v.owner_id=u.owner_id and v.driver_id=u.id
        where u.id=$1 and u.owner_id=$2 and 'driver'=any(u.roles)
        limit 1`, [user.id, clientId]);
      if (!current) throw forbidden('Водитель больше не закреплён за автопарком');
    }
    if(i.recommendationId){
      // Advice is not a price acceptance: normal paid checkout follows.
      const parentId=i.parallelWith??i.continueFrom??i.fromConsult;
      if(!parentId)throw bad('recommendation_without_parent','Нужна исходная заявка');
      await this.continuations.validateForOrder(user,i.recommendationId,parentId,i.service);
    }
    // A second tow can be explicitly parallel, while normal continuations
    // remain sequential. Both have their own tariff, agreement and ledger.
    if (i.parallelWith && i.continueFrom)
      throw bad('bad_link', 'Выберите последовательное продолжение или параллельный эвакуатор');
    if (!i.parallelWith && (i.parallelConsent || i.parallelCallOut != null))
      throw bad('parallel_requires_source', 'Для второго выезда укажите первую заявку');
    let previous: any = null;
    if (i.continueFrom || i.parallelWith) {
      if (i.fromConsult || i.service !== 'tow')
        throw bad('bad_continuation', 'Совместное обращение поддерживает выезд и эвакуацию');
      previous = await this.db.one<any>('select * from orders where id=$1', [i.continueFrom ?? i.parallelWith]);
      if (!previous || previous.client_id !== clientId || (user.owner_id && previous.created_by !== user.id))
        throw forbidden('Продолжить можно только собственное обращение');
      const source = await this.mustSee(user, previous.id);
      if (this.actorOf(user, source) !== 'client')
        throw forbidden('Продолжить можно только действующее обращение своего автопарка');
      if (i.parallelWith) {
        if (user.owner_id || user.roles.includes('driver'))
          throw forbidden('Параллельный второй выезд с отдельной оплатой подтверждает владелец автопарка');
        if (i.parallelConsent !== true || !Number.isSafeInteger(i.parallelCallOut))
          throw bad('need_parallel_consent', 'Отдельно подтвердите стоимость второго выезда');
        if (!['electric','diag','air','autonomy','tyre','hydraulics'].includes(previous.service) ||
            !['accepted','en_route','arrived','working','awaiting_confirmation'].includes(previous.status))
          throw conflict('stage_not_ready', 'Для параллельной эвакуации сначала должен быть принят выезд мастера');
        if (previous.location_region && i.regionId !== previous.location_region)
          throw bad('different_location', 'Регион второго выезда должен совпадать с первым');
        if (i.zoneId !== previous.zone_id)
          throw bad('different_location', 'Тарифная зона должна совпадать с первым этапом');
      } else if (previous.status !== 'completed' ||
          !['cause_found', 'not_found'].includes(previous.result) || previous.service === 'tow')
        throw conflict('stage_not_ready', 'Предыдущий этап не завершён или не требует эвакуации');
      const existing = await this.db.one('select id from orders where continuation_of=$1 and status<>$2', [previous.id, 'cancelled']);
      if (existing) throw conflict('continuation_exists', 'Следующий этап этого обращения уже оформлен');
      if (previous.vehicle_id && i.vehicleId && previous.vehicle_id !== i.vehicleId)
        throw bad('different_vehicle', 'Продолжение относится к тому же грузовику');
      if (i.garageTrailerId && i.garageTrailerId !== previous.garage_trailer_id)
        throw bad('different_trailer','Продолжение относится к прицепу исходной заявки');
      i = { ...i, isSos: true, vehicleId: previous.vehicle_id ?? i.vehicleId,
        garageTrailerId: previous.garage_trailer_id ?? undefined,
        brand: previous.brand ?? i.brand, model: previous.model ?? i.model, year: previous.year ?? i.year,
        address: i.parallelWith ? previous.address : i.address || previous.address,
        lat: i.parallelWith ? previous.lat : i.lat ?? previous.lat,
        lng: i.parallelWith ? previous.lng : i.lng ?? previous.lng,
        description: i.description || previous.description || 'Эвакуация после выездного ремонта',
        site: i.site ?? previous.site ?? undefined };
    }
    if (i.fromConsult && i.service === 'consult')
      throw bad('bad_consult', 'Для продолжения консультации выберите выездную услугу');
    const sourceConsult = i.fromConsult ? await this.mustSee(user, i.fromConsult) : null;
    if (sourceConsult) {
      const c = sourceConsult;
      if (c.service !== 'consult' || c.client_id !== clientId || this.actorOf(user, c) !== 'client')
        throw bad('bad_consult', 'Консультация не найдена');
      const differs = (given: unknown, original: unknown) => given != null && original != null &&
        String(given).trim().toLowerCase() !== String(original).trim().toLowerCase();
      // A manual snapshot has no garage identity. Never attach the first
      // vehicle from the current garage to it, even if the labels match.
      if ((i.vehicleId && i.vehicleId.toLowerCase() !== c.vehicle_id) ||
          differs(i.brand, c.brand) || differs(i.model, c.model) || differs(i.year, c.year))
        throw bad('different_vehicle', 'Заключение относится к исходной машине. Для другой машины создайте отдельную заявку.');
      if (i.garageTrailerId && i.garageTrailerId.toLowerCase() !== c.garage_trailer_id)
        throw bad('different_trailer', 'Продолжение относится к прицепу исходной консультации');
      i = { ...i, vehicleId: c.vehicle_id ?? undefined, garageTrailerId: c.garage_trailer_id ?? undefined,
        brand: c.brand ?? i.brand, model: c.model ?? i.model, year: c.year ?? i.year };
    }
    let brand = i.brand ?? null;
    let model = i.model ?? null;
    let year = i.year ?? null;
    if (i.vehicleId) {
      const v = await this.db.one<{ brand: string; model: string | null; year: number | null; driver_id: string | null }>(
        'select brand, model, year, driver_id from vehicles where id=$1 and owner_id=$2', [i.vehicleId, clientId]);
      if (!v) throw bad('bad_vehicle', 'Машина не найдена в гараже');
      if (user.owner_id && v.driver_id !== user.id) throw forbidden('Эта машина закреплена за другим водителем');
      brand = brand ?? v.brand;
      model = model ?? v.model;
      year = year ?? v.year;
    }
    // A targeted invitation is only valid for a performer who already worked
    // for this fleet; arbitrary account IDs cannot be targeted.
    const preferredId = i.preferredPerformerId ?? null;
    if (preferredId) {
      const previousHire = await this.db.one(
        "select 1 from orders past join performer_profiles p on p.user_id=past.performer_id" +
        " where past.client_id=$1 and past.performer_id=$2 and past.status='completed'" +
        " and p.kind=$3 limit 1",
        [clientId,preferredId,performerKindFor(i.service)]);
      if (!previousHire) throw forbidden('Пригласить первым можно только ранее работавшего с вашим парком специалиста этого направления');
    }
    // Critical: validate the declared location independently of the price zone,
    // before INSERT, bank hold, owner approval or dispatch. Never guess by IP.
    try { assertRegionalTariff(i, true); }
    catch (e) { if (e instanceof CoverageError) throw bad(e.code, e.message); throw e; }
    const night = isConsult ? false : i.night ?? isNight(all.pricing, this.now());
    const tier = i.tier ?? 'eco';
    const est = estimate(all.pricing, { service: i.service, tier, zoneId: i.zoneId, night, group: !isConsult && !!i.groupTrip });
    if (isConsult && i.expectedConsultPrice !== undefined && i.expectedConsultPrice !== est.callOut)
      throw conflict('consult_price_changed', 'Цена консультации изменилась. Обновите заявку и подтвердите новую сумму.');
    if (i.parallelWith && i.parallelCallOut !== est.callOut)
      throw conflict('parallel_price_changed', 'Цена эвакуации изменилась. Проверьте и подтвердите новую сумму');
    const defaultFee = method === 'cash' ? (all.fees.cashChargesClientFee ? all.fees.clientFeePct : 0) : all.fees.clientFeePct;
    // Персональный сбор клиента (назначает администратор) важнее общего. Консультация — фиксированная цена, сбор уже внутри.
    const personal = await this.db.one<{ fee_pct_override: string | null }>('select fee_pct_override from users where id=$1', [clientId]);
    const feePct = isConsult ? 0 : personal?.fee_pct_override != null ? Number(personal.fee_pct_override) : defaultFee;

    // The visit and consultation share a case root, but remain separate contracts.
    const consultOf = sourceConsult?.id ?? null;
    const consultRootId = sourceConsult?.case_root_id ?? consultOf;

    // Freeze the effective *lower* promotional rate when an order is created.
    // A general free-until period is not a reason to charge the same order
    // after the administrator changes that setting or its date passes.
    // Specific service campaigns retain their existing priority.
    const createdAt = this.now();
    const campaign = this.ops ? await this.ops.commissionFor(i.service, createdAt) : null;
    const freeUntil = all.fees.freeUntil;
    const generalFreeAtCreation = !!freeUntil &&
      createdAt <= new Date(freeUntil + 'T23:59:59+03:00');
    const frozenCommissionPct = campaign?.commission_pct ??
      (generalFreeAtCreation ? 0 : null);

    // Водитель парка: что ему можно и до какой суммы. SOS — всегда, без подтверждения.
    const gate = user.owner_id && !i.isSos ? await this.fleetGate(user, i.service, est.callOut) : null;
    let reused = false;
    const insertOrder = (q: Queryable, discount: number) => q.one(
      `with trailer_choice as (
         select t.id,t.brand,t.model,t.year,t.plate from garage_trailers t
         join users u on u.id=$2::uuid and u.status='active' and u.deleted_at is null
         where t.id=$42::uuid and t.owner_id=$1::uuid::text and t.archived_at is null
         and ((u.id=$1::uuid and u.owner_id is null and 'client'=any(u.roles) and not ('driver'=any(u.roles)))
           or (u.owner_id=$1::uuid and 'driver'=any(u.roles) and exists(
             select 1 from garage_couplings g join vehicles v on v.id=g.truck_id
             where g.trailer_id=t.id and g.owner_id=t.owner_id and g.ended_at is null
             and v.owner_id=$1::uuid and v.driver_id=u.id and ($3::uuid is null or v.id=$3))))
         for share of t
       ) insert into orders(client_id, created_by, vehicle_id, service, is_sos, problem, description, address, lat, lng,
          zone_id, night, group_trip, tier, brand, estimate, payment_method, client_fee_pct, destination, cargo, loaded, driver_on_site,
          consult_of, discount_amount, discount_reason, model, year, site, status, owner_note,
          commission_pct_override, commission_campaign_id, case_root_id, continuation_of,
          create_request_key,create_request_hash,location_region,preferred_performer_id,parallel_consent,continuation_recommendation_id,verified_only,garage_trailer_id,trailer_snapshot)
       select $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,
         (select jsonb_build_object('brand',brand,'model',model,'year',year,'plate',plate) from trailer_choice)
       where ($1::uuid=$2::uuid or exists (
         select 1 from users u join vehicles v
           on v.owner_id=u.owner_id and v.driver_id=u.id
         where u.id=$2 and u.owner_id=$1 and 'driver'=any(u.roles)
           and ($3::uuid is null or v.id=$3)
         limit 1 for share of v
       )) and ($42::uuid is null or exists(select 1 from trailer_choice)) returning *`,
      [clientId, user.id, i.vehicleId ?? null, i.service, !!i.isSos, i.problem ?? null, i.description ?? null, isConsult ? null : i.address ?? null,
        isConsult ? null : i.lat ?? null, isConsult ? null : i.lng ?? null, est.zoneId, night, est.group, tier, brand, est, method, feePct,
        i.destination ?? null, i.cargo ?? null, i.loaded ?? null, i.driverOnSite ?? null,
        consultOf, discount, discount ? CONSULT_DISCOUNT : null, model, year, isConsult ? null : i.site ?? null,
        gate ? 'awaiting_owner' : 'searching', gate, frozenCommissionPct, campaign?.id ?? null,
        previous ? (previous.case_root_id ?? previous.id) : consultRootId, previous?.id ?? null,
        requestKey,requestHash, isConsult ? null : i.regionId, preferredId,
        i.parallelWith ? {sourceOrderId:previous.id,sourceNumber:previous.number,
          actorId:user.id,approvedAt:this.now().toISOString(),secondCallOut:est.callOut,
          paymentMethod:method,independentCharge:true} : null, i.recommendationId ?? null, !!i.verifiedOnly,i.garageTrailerId??null],
    );
    const createOrder = sourceConsult ? this.db.tx(async q => {
      // Wait for other creations on this consultation before checking use.
      // Under READ COMMITTED the next statement sees the winner's new order.
      const c = await q.one(`select * from orders where id=$1 and client_id=$2 and service='consult' for update`,
        [consultOf, clientId]);
      if (!c) throw forbidden('Нет доступа к консультации');
      if (requestKey) {
        const prior = await q.one('select id,create_request_hash from orders where created_by=$1 and create_request_key=$2',
          [user.id, requestKey]);
        if (prior) { reused = true; return prior; }
      }
      if (!['accepted', 'awaiting_confirmation', 'completed'].includes(c.status))
        throw conflict('stage_not_ready', 'По этой консультации сейчас нельзя оформить выезд. Откройте её заново.');
      if (c.vehicle_id !== sourceConsult.vehicle_id || c.garage_trailer_id !== sourceConsult.garage_trailer_id ||
          c.brand !== sourceConsult.brand || c.model !== sourceConsult.model || c.year !== sourceConsult.year ||
          c.case_root_id !== sourceConsult.case_root_id)
        throw conflict('consult_changed', 'Данные консультации изменились. Откройте её заново.');
      const current = await q.one(`select id from users where id=$1 and status='active' and deleted_at is null
        and ((id=$2 and owner_id is null and 'client'=any(roles) and not ('driver'=any(roles)))
          or (id=$3 and owner_id=$2 and 'driver'=any(roles))) for share`, [user.id, clientId, c.created_by]);
      if (!current) throw forbidden('Нет доступа к консультации');
      // Coupling changes lock the trailer first. Wait here so that the INSERT
      // checks the current driver, coupling and trailer in a fresh snapshot.
      if (c.garage_trailer_id && !await q.one(`select 1 from garage_trailers
        where id=$1 and owner_id=$2 and archived_at is null for share`, [c.garage_trailer_id, clientId]))
        throw forbidden('Прицеп недоступен или сцепка изменилась');
      if (c.vehicle_id && !await q.one('select 1 from vehicles where id=$1 and owner_id=$2 for share',
          [c.vehicle_id, clientId])) throw bad('bad_vehicle', 'Машина не найдена в гараже');
      return insertOrder(q, await this.consultationDiscount(q, c, all.pricing.consult));
    }) : insertOrder(this.db, 0);
    const order = await createOrder.catch(async (e: any) => {
      if (e?.code === '23505' && e?.constraint === 'orders_create_key_unique') {
        const prior = await this.db.one<any>(
          'select * from orders where created_by=$1 and create_request_key=$2',
          [user.id,requestKey]);
        if (prior) { reused = true; return prior; }
      }
      if (e?.code === '23505' && e?.constraint === 'orders_one_live_continuation_idx')
        throw conflict('continuation_exists', 'Этап уже оформлен: откройте его из обращения');
      if (e?.code === '23505' && e?.constraint === 'orders_recommendation_once')
        throw conflict('recommendation_already_used', 'По этой рекомендации уже создан отдельный заказ');
      throw e;
    });
    if (reused) return reuse(order!);
    if (!order) throw forbidden(i.garageTrailerId?'Прицеп недоступен или сцепка изменилась':'Вы больше не закреплены за машиной этого автопарка');
    await this.event(this.db, order.id, user.id, 'created', { estimate: est, sos: !!i.isSos,
      continuationOf: previous?.id ?? null, parallel:!!i.parallelWith });
    if (i.parallelWith) {
      await this.event(this.db, previous!.id, user.id, 'parallel_tow_requested',
        {towOrderId:order!.id,acknowledgedCallOut:est.callOut});
      await this.notifier.notify([previous!.performer_id], {type:'order',orderId:previous!.id},
        {kind:'normal',title:'К вашей заявке приглашён эвакуатор',
          body:'Второй выезд согласован владельцем. Погрузка начнётся после освобождения автомобиля.',
          data:{orderId:previous!.id,towOrderId:order!.id}});
    }

    if (gate) {
      await this.event(this.db, order!.id, user.id, 'owner_approval_requested', { reason: gate });
      await this.notifier.notify([clientId], { type: 'order', orderId: order!.id, status: 'awaiting_owner' },
        { kind: 'normal', title: 'Водитель просит подтвердить заказ', body: `${SERVICE_TITLE[i.service] ?? i.service} · ${(est.callOut / 100).toLocaleString('ru-RU')} ₽ — ${gate}`, data: { orderId: order!.id } });
      return { order: await this.view(user, order!.id), confirmationUrl: null };
    }
    return this.launch(user, order);
  }

  private assertLaunchCoverage(order: any) {
    // Owner-approved requests can launch later. Recheck the frozen location
    // snapshot before creating a bank hold. Do not reprice legacy orders with
    // a NULL region: their agreed amounts/cancellations remain unchanged.
    if (order.location_region != null) {
      try {
        assertRegionalTariff({
          service: order.service, regionId: order.location_region,
          zoneId: order.zone_id, address: order.address,
          lat: order.lat, lng: order.lng,
        }, true);
      } catch (e) {
        if (e instanceof CoverageError) throw bad(e.code, e.message);
        throw e;
      }
    }
  }

  /** Заявка пошла в работу: оплата (холд) и вызов исполнителей */
  async launch(user: AuthUser, order: any) {
    this.assertLaunchCoverage(order);
    const pay = await this.payments.onCreated(order);
    if (!pay.holdRequired) await this.startDispatch(order!.id);
    return { order: await this.view(user, order!.id), confirmationUrl: pay.confirmationUrl ?? null };
  }

  /** null — можно сразу; строка — почему нужно подтверждение владельца; запрещено — ошибка */
  async fleetGate(user: Pick<AuthUser,'id'|'owner_id'>, service: string, amount: number, q:Queryable=this.db): Promise<string | null> {
    if (!user.owner_id) throw forbidden('Нет действующей привязки к автопарку');
    const owner = await q.one<{ fleet: any }>('select fleet from users where id=$1', [user.owner_id]);
    const f = owner?.fleet ?? {};
    const kind = service === 'consult' ? 'consult' : service === 'tow' ? 'tow' : 'repair';
    if (f.allow?.[kind] === false) throw forbidden(kind === 'tow' ? 'Владелец не разрешил вызывать эвакуатор — только SOS' : kind === 'consult' ? 'Владелец не разрешил консультации' : 'Владелец не разрешил вызывать мастера — только SOS');
    if (f.mode === 'approve') return 'всё через владельца';
    if (f.perOrder != null && amount > f.perOrder) return `дороже лимита на заказ ${(f.perOrder / 100).toLocaleString('ru-RU')} ₽`;
    if (f.perMonth != null) {
      const spent = await this.monthSpent(user.id,user.owner_id,q);
      if (spent + amount > f.perMonth) return `сверх лимита на месяц ${(f.perMonth / 100).toLocaleString('ru-RU')} ₽`;
    }
    return null;
  }

  /** The payer stays on the original order even after the driver changes fleets. */
  async monthSpent(driverId: string, ownerId: string,q:Queryable=this.db) {
    const r = await q.one<{ s: number }>(
      `select coalesce(sum(coalesce(call_out_amount, (estimate->>'callOut')::int, 0) + coalesce(work_amount, 0)), 0)::int as s from orders
        where created_by=$1 and client_id=$2 and status not in ('cancelled','no_performer','awaiting_owner')
          and created_at >= date_trunc('month', now() at time zone 'Europe/Moscow') at time zone 'Europe/Moscow'`, [driverId, ownerId]);
    return r?.s ?? 0;
  }

  /** Владелец: подтвердить заказ водителя или отказать */
  async ownerDecision(owner: AuthUser, orderId: string, approve: boolean, reason?: string) {
    const o = await this.db.one('select * from orders where id=$1 and client_id=$2', [orderId, owner.id]);
    if (!o) throw notFound('Заявка не найдена');
    if (o.status !== 'awaiting_owner') throw conflict('bad_status', 'Заявка уже не ждёт подтверждения');
    if (approve) await this.payments.assertMethodAllowed(o.payment_method);
    const why = reason?.trim() || 'Владелец отклонил заказ';
    const notice = {
      kind: 'normal' as const, data: { orderId },
      title: approve ? 'Владелец подтвердил заказ' : 'Владелец отклонил заказ',
      body: approve ? 'Решение сохранено. Проверьте статус заявки.' : why,
    };
    const { order, message, driverId } = await this.db.tx(async q => {
      const account = await q.one(`select id from users where id=$1 and status='active'
        and deleted_at is null and owner_id is null and 'client'=any(roles)
        and not ('driver'=any(roles)) for share`, [owner.id]);
      if (!account) throw forbidden('Парком управляет только владелец автопарка');

      // Keep interrupted invoice searches visible to the existing SLA recovery.
      // An online order must wait for its hold before dispatch can begin.
      const order = approve
        ? await q.one(`update orders set status='searching',
            dispatch_started_at=case when payment_method in ('invoice','cash') then $3::timestamptz else null end
            where id=$1 and status='awaiting_owner' and client_id=$2 and payment_method=$4 returning *`,
            [orderId, owner.id, this.now(), o.payment_method])
        : await q.one(`update orders set status='cancelled', cancel_reason=$2, cancelled_at=now()
            where id=$1 and status='awaiting_owner' and client_id=$3 returning *`, [orderId, why, owner.id]);
      if (!order) throw conflict('bad_status', 'Заявка уже не ждёт подтверждения');
      if (approve) this.assertLaunchCoverage(order);
      await this.event(q, orderId, owner.id, approve ? 'owner_approved' : 'owner_rejected',
        approve ? { initialDispatch: order.payment_method !== 'online' } : { reason: why });
      const message = approve ? null : await q.one(
        `insert into chat_messages(order_id, sender_id, kind, body) values ($1, null, 'system', $2)
          returning id, order_id, sender_id, kind, body, created_at`,
        [orderId, `Владелец отклонил заказ: ${why}`]);

      // Lock the driver's current assignment through the inbox write. A former
      // driver must not receive the decision, even if they created the order.
      const driver = await q.one<{ id: string }>(`select u.id from users u join vehicles v
        on v.owner_id=u.owner_id and v.driver_id=u.id
        where u.id=$1 and u.owner_id=$2 and u.status='active' and u.deleted_at is null
          and 'driver'=any(u.roles) and ($3::uuid is null or v.id=$3)
        limit 1 for share of u,v`, [order.created_by, order.client_id, order.vehicle_id]);
      if (driver) await q.query(
        "insert into notifications(user_id,kind,title,body,data) values($1,'order',$2,$3,$4)",
        [driver.id, notice.title, notice.body, notice.data]);
      return { order, message, driverId: driver?.id };
    });

    // Recheck the assignment after commit. A failed socket or push must not
    // prevent launch, and a launch error must remain visible to the caller.
    const delivery = currentChatPeople(this.db, orderId).then(async people => {
      const current = people.filter(p => p.who === 'owner' || (p.who === 'driver' && p.id === driverId));
      if (message) this.notifier.live(current.map(p => p.id), { type: 'chat', message });
      if (driverId && current.some(p => p.id === driverId))
        await this.notifier.deliverStored([driverId], { type: 'order', orderId, status: order.status }, notice);
    }).catch(() => console.warn('[owner-decision] realtime delivery failed'));
    if (approve) {
      const [launched] = await Promise.all([this.launch(owner, order), delivery]);
      return launched.order;
    }
    await delivery;
    return this.view(owner, orderId);
  }

  // Очередь вызова ---------------------------------------------------------

  /** Шаг 1: звоним приоритетным (вы с отцом). Нет таких или не взяли — шаг 2, общие торги. */
  async startDispatch(orderId: string, exclude: string[] = []) {
    const all = await this.settings.all();
    const order = await this.db.one('select * from orders where id=$1', [orderId]);
    if (!order || order.status !== 'searching') return;
    // One standard first invitation, if the chosen former performer is eligible.
    if (order.preferred_performer_id && await this.invitePreferred(order, all, exclude)) return;
    if (!all.dispatch.priorityFirst) return this.auction.start(orderId, exclude);
    const kind = performerKindFor(order.service);
    const list = await this.db.query<Candidate>(
      `select p.user_id, p.kind, p.specialties, p.brands, p.is_priority, p.paused, p.line_status, p.verification,
              p.lat, p.lng, p.prep_minutes, u.rating, p.accepts_group, u.status as user_status, p.schedule, p.off_schedule_until, p.extras,
              (select coalesce(-sum(amount),0)::int from ledger_entries l
                where l.performer_id = p.user_id and l.kind in ('cash_commission','cash_commission_paid')) as cash_debt
         from performer_profiles p join users u on u.id = p.user_id
        where p.kind = $1 and p.user_id <> $2 and p.is_priority
          and not exists (select 1 from performer_time_reservations r where r.performer_id=p.user_id
            and r.status='confirmed' and r.ends_at>$3)
          and not exists (select 1 from orders x where x.performer_id=p.user_id and x.status in ('accepted','en_route','arrived','working','awaiting_confirmation') and not (x.status='awaiting_confirmation' and (
                   x.service='consult' or exists (
                     select 1 from order_unilateral_closures uc
                       where uc.order_id=x.id and uc.status in ('pending_client','disputed')))))`,
      [kind, order.client_id, this.now()],
    );
    const already = await this.db.query<{ performer_id: string }>('select performer_id from order_dispatch where order_id=$1', [orderId]);
    const stage=this.auction.stages(order,all.dispatch)?.[0]??null;
    const ranked = rankCandidates(order as any, list, {
      radiusKm: stage?.radiusKm??all.dispatch.radiusKm,
      maxCandidates: all.dispatch.maxCandidates,
      cashDebtLimit: all.fees.cashDebtLimit, now: this.now(),
      exclude: new Set([...exclude, ...already.map((a) => a.performer_id), order.created_by, ...(await this.blockedBy(order.client_id))]),
    });
    const eligible=await this.auction.stagedCandidates(order,list,ranked,stage);
    if (!eligible.length) return this.auction.start(orderId, exclude);
    const base = already.length;
    for (const [i, r] of eligible.entries()) {
      await this.enlist(r.user_id,
        stage ?
          `insert into order_dispatch(order_id,performer_id,rank,distance_km,road_eta_minutes)
           select $1,$2,$3,$4,$5 from orders where id=$1 and status='searching'
           on conflict do nothing returning id`:
          `insert into order_dispatch(order_id, performer_id, rank, distance_km) values ($1,$2,$3,$4) on conflict do nothing`,
        stage?[orderId,r.user_id,base+i,r.distanceKm,r.roadEtaMinutes]:
          [orderId,r.user_id,base+i,r.distanceKm],!!stage);
    }
    await this.db.query('update orders set dispatch_started_at = coalesce(dispatch_started_at, now()) where id=$1', [orderId]);
    await this.event(this.db, orderId, null, 'dispatch_started', { candidates: ranked.length });
    await this.ringNext(orderId);
  }

  /** Invite a previously hired specialist once, under ordinary route and capacity checks. */
  private async invitePreferred(order: any, all: Awaited<ReturnType<SettingsService['all']>>, exclude: string[]) {
    const performerId = order.preferred_performer_id as string;
    const prior = await this.db.one(
      'select 1 from order_dispatch where order_id=$1 and performer_id=$2', [order.id,performerId]);
    if (prior) return false;
    const list = await this.db.query<Candidate>(
      "select p.user_id,p.kind,p.specialties,p.brands,p.is_priority,p.paused,p.line_status,p.verification," +
      " p.lat,p.lng,p.prep_minutes,u.rating,p.accepts_group,u.status as user_status,p.schedule,p.off_schedule_until,p.extras," +
      " (select coalesce(-sum(amount),0)::int from ledger_entries l" +
      " where l.performer_id=p.user_id and l.kind in ('cash_commission','cash_commission_paid')) as cash_debt" +
      " from performer_profiles p join users u on u.id=p.user_id" +
      " where p.user_id=$1 and p.kind=$2" +
      " and not exists (select 1 from performer_time_reservations r where r.performer_id=p.user_id and r.status='confirmed' and r.ends_at>$3) and not exists" +
      " (select 1 from orders x where x.performer_id=p.user_id and" +
      " x.status in ('accepted','en_route','arrived','working','awaiting_confirmation')" +
      " and not (x.status='awaiting_confirmation' and (x.service='consult' or exists (" +
      " select 1 from order_unilateral_closures uc where uc.order_id=x.id" +
      " and uc.status in ('pending_client','disputed')))))",
      [performerId,performerKindFor(order.service),this.now()]);
    const policy = this.auction.stages(order, all.dispatch);
    const stage = policy?.[Number(order.sos_dispatch_stage??0)]??null;
    const ranked = rankCandidates(order as any,list,{
      radiusKm: stage?.radiusKm??all.dispatch.radiusKm, maxCandidates:1,
      cashDebtLimit: all.fees.cashDebtLimit, now:this.now(),
      exclude: new Set([...exclude,order.client_id,order.created_by,...(await this.blockedBy(order.client_id))]),
    });
    const eligible = await this.auction.stagedCandidates(order,list,ranked,stage);
    const candidate = eligible[0];
    if (!candidate) return false;
    const inserted = await this.enlist(performerId,
      "insert into order_dispatch(order_id,performer_id,rank,distance_km,road_eta_minutes)" +
      " select $1,$2,0,$3,$4 from orders where id=$1 and status='searching'" +
      " on conflict(order_id,performer_id) do nothing returning id",
      [order.id,performerId,candidate.distanceKm,candidate.roadEtaMinutes],true);
    if (!inserted) return false;
    await this.db.query(
      "update orders set dispatch_started_at=coalesce(dispatch_started_at,$2)" +
      " where id=$1 and status='searching'",[order.id,this.now()]);
    if (!inserted) return false;
    await this.event(this.db,order.id,null,'preferred_invited',{performerId});
    await this.ringNext(order.id);
    return true;
  }

  // The SLA incident is unique per search. If its first recovery also
  // fails, the normal scheduler may resume this exact unstarted search,
  // never a retry, an online hold, or an already attempted invitation.
  private readonly stalledApproval = `o.status='searching' and o.auction_until is null
    and o.owner_note is not null and o.payment_method in ('invoice','cash')
    and exists(select 1 from order_sla_incidents i where i.order_id=o.id and i.stage='searching'
      and i.stage_started_at=o.dispatch_started_at and i.review_state='open')
    and exists(select 1 from order_events e where e.order_id=o.id and e.type='owner_approved'
      and e.actor_id=o.client_id and e.data->>'initialDispatch'='true')
    and not exists(select 1 from order_events e where e.order_id=o.id and e.type in
      ('retry','performer_dropped','auction_started','ringing'))
    and not exists(select 1 from order_dispatch d where d.order_id=o.id and d.status<>'queued')`;

  private async resumeStalledApprovals() {
    const rows = await this.db.query<{id:string}>(`select o.id from orders o where ${this.stalledApproval}
      and not exists(select 1 from order_events e where e.order_id=o.id and e.type='owner_dispatch_retry'
        and e.created_at > $1::timestamptz - interval '1 minute')
      order by o.dispatch_started_at,o.id limit 25`, [this.now()]);
    for (const { id } of rows) {
      await this.ringNext(id, false, true).catch(() => console.warn('[owner-decision] dispatch recovery failed'));
    }
  }

  /** Звоним следующему приоритетному; очередь кончилась — общие торги */
  async ringNext(orderId: string, queuedOnly = false, approvalRecoveryOnly = false) {
    const all = await this.settings.all();
    // Serialize capacity and persisted invitation/event writes per order.
    // No performer locks here: accept/expiry own the performer lock first.
    const claimed = await this.db.tx(async q => {
      const order = await q.one('select * from orders where id=$1 for update', [orderId]);
      if (!order || order.status !== 'searching' || order.auction_until) return null;
      if (!queuedOnly && order.owner_note && order.dispatch_started_at) {
        const stalled = await q.one(`select
            exists(select 1 from order_dispatch d where d.order_id=o.id) as queued,
            exists(select 1 from order_events e where e.order_id=o.id and e.type='dispatch_started') as ranked,
            exists(select 1 from order_events e where e.order_id=o.id and e.type='owner_dispatch_retry'
              and e.created_at > $2::timestamptz - interval '1 minute') as recent
          from orders o where o.id=$1 and ${this.stalledApproval}`, [orderId, this.now()]);
        if (approvalRecoveryOnly && !stalled) return null;
        if (stalled && !stalled.queued && !stalled.ranked) {
          // Claim one attempt under the order lock before re-running the
          // preferred/priority selection outside the transaction.
          if (stalled.recent) return null;
          await q.query("insert into order_events(order_id,type,created_at) values($1,'owner_dispatch_retry',$2)",
            [orderId, this.now()]);
          return { restart: true as const };
        }
      } else if (approvalRecoveryOnly) return null;
      if (queuedOnly && (!order.dispatch_started_at || !await q.one(
        `select 1 where exists(select 1 from order_dispatch where order_id=$1 and status in ('missed','declined','cancelled'))
           and not exists(select 1 from order_dispatch where order_id=$1 and status in ('ringing','bidding'))`, [orderId]))) return null;
      const parallel = order.is_sos ? all.dispatch.parallelSos : all.dispatch.parallel;
      const ringing = await q.one<{c:number}>(
        "select count(*)::int c from order_dispatch where order_id=$1 and status='ringing'", [orderId]);
      const free = parallel - (ringing?.c ?? 0);
      if (free <= 0 || (queuedOnly && (ringing?.c ?? 0) !== 0)) return null;
      const now = this.now(), until = new Date(now.getTime() + all.dispatch.ringSeconds * 1000);
      // Revalidate stored queue entries against current performer eligibility;
      // keep original queue rank rather than silently reranking the search.
      const stages=this.auction.stages(order,all.dispatch);
      const stage=stages?.[Number(order.sos_dispatch_stage??0)]??null;
      if(stages && (!stage || !this.auction.roadEta))return null;
      const queued = await q.query<Candidate & {dispatch_id:string; roles:string[]; deleted_at:Date|null; road_eta_minutes:number|null}>(
        `select p.*,u.rating,u.status as user_status,u.roles,u.deleted_at,d.id as dispatch_id,d.road_eta_minutes,
          (select coalesce(-sum(amount),0)::int from ledger_entries l where l.performer_id=p.user_id
            and l.kind in ('cash_commission','cash_commission_paid')) as cash_debt
         from order_dispatch d join performer_profiles p on p.user_id=d.performer_id
         join users u on u.id=p.user_id
         where d.order_id=$1 and d.status='queued'
           and not exists(select 1 from performer_time_reservations r where r.performer_id=d.performer_id
             and r.status='confirmed' and r.ends_at>$2)
           and not exists(select 1 from orders x where x.performer_id=d.performer_id
             and x.status in ('accepted','en_route','arrived','working','awaiting_confirmation')
             and not(x.status='awaiting_confirmation' and (x.service='consult' or exists(
               select 1 from order_unilateral_closures uc where uc.order_id=x.id
                 and uc.status in ('pending_client','disputed')))))
           and not exists(select 1 from performer_blocks b where b.performer_id=d.performer_id and b.client_id=$3)
           and not exists(select 1 from client_prefs b where b.performer_id=d.performer_id and b.client_id=$3 and b.pref='hide')
         order by d.rank,d.id`, [orderId,now,order.client_id]);
      const ids = queued.filter(p => {
        if(p.deleted_at || !Array.isArray(p.roles) ||
          !p.roles.includes(p.kind==='ecu'?'master':p.kind) ||
          p.user_id===order.client_id || p.user_id===order.created_by)return false;
        const ranked=rankCandidates(order as any,[p],{radiusKm:stage?.radiusKm??all.dispatch.radiusKm,
          maxCandidates:1,cashDebtLimit:all.fees.cashDebtLimit,now})[0];
        if(!ranked)return false;
        // A persisted road-verified invitation must not silently become an
        // ordinary distance-only invitation when the staged policy disappears.
        // No network request inside the order transaction; stored ETA is
        // evidence of the original ranking, not a fresh route-time promise.
        if(!stage)return p.road_eta_minutes==null;
        return ranked.distanceKm!==null && typeof p.road_eta_minutes==='number' &&
          Number.isFinite(p.road_eta_minutes) && p.road_eta_minutes>=0 &&
          p.road_eta_minutes<=stage.maxRoadEtaMinutes;
      }).slice(0,free).map(p=>p.dispatch_id);
      const next = await q.query<{id:string;performer_id:string;distance_km:number|null}>(
        "update order_dispatch set status='ringing',ring_until=$2,sent_at=$3,priority_notify_pending=true where id=any($1::uuid[]) and status='queued' returning id,performer_id,distance_km",
        [ids,until,now]);
      for(const n of next) await this.event(q,orderId,null,'ringing',{performerId:n.performer_id});
      return {order,now,until,next,startAuction:!queuedOnly&&!next.length&&(ringing?.c??0)===0};
    });
    if(!claimed)return;
    if (claimed.restart) {
      await this.startDispatch(orderId);
      return;
    }
    const {now,next,startAuction}=claimed;
    if(startAuction)return this.auction.start(orderId);
    for(const n of next)await this.deliverPriorityCall(n.id,now);
  }

  /** Claim only a never-attempted, current invitation. The marker is
   * consumed BEFORE transport: a crash with unknown delivery must not
   * cause another automatic full-screen call. No external I/O in tx. */
  private async deliverPriorityCall(id:string,sentAt:Date) {
    const all=await this.settings.all();
    const claimed=await this.db.tx(async q=>{
      const pending=await q.one<{order_id:string;performer_id:string}>(
        "select order_id,performer_id from order_dispatch where id=$1 and sent_at=$2 and status='ringing' and priority_notify_pending and ring_until>$3",
        [id,sentAt,this.now()]);
      if(!pending)return null;
      if(!await this.lockEligiblePerformer(q,pending.performer_id,pending.order_id,all.fees.cashDebtLimit)){
        // Leave the unsent marker intact: expiry must not penalize the
        // performer for a call that was never attempted.
        return null;
      }
      if(await this.busyWith(q,pending.performer_id,null)||await this.hasUpcomingReservation(q,pending.performer_id))return null;
      const n=await q.one<{order_id:string;performer_id:string;distance_km:number|null;ring_until:Date}>(
        `update order_dispatch d set priority_notify_pending=false from orders o
          where d.id=$1 and d.sent_at=$2 and d.status='ringing' and d.priority_notify_pending
            and d.ring_until>$3 and o.id=d.order_id and o.status='searching' and o.auction_until is null
          returning d.order_id,d.performer_id,d.distance_km,d.ring_until`,[id,sentAt,this.now()]);
      if(!n)return null;
      const order=await q.one('select * from orders where id=$1',[n.order_id]);
      if(!order)throw new Error('Claimed invitation has no order');
      return {n,order};
    });
    if(!claimed)return;
    const {n,order}=claimed,orderId=n.order_id,until=new Date(n.ring_until),est=order.estimate;
    if(!await this.db.one(
      `select 1 from order_dispatch d join orders o on o.id=d.order_id
        join users u on u.id=d.performer_id
        where d.id=$1 and d.sent_at=$2 and d.status='ringing' and d.ring_until>$3
          and o.status='searching' and o.auction_until is null and u.status='active' and u.deleted_at is null
          and u.roles && array['master','tow','service']::text[]`,[id,sentAt,this.now()]))return;
    const remainingMs=until.getTime()-this.now().getTime();
    if(remainingMs<=0)return;
    await this.notifier.notify([n.performer_id], {
      type:'incoming_call', orderId, number:order.number, service:order.service, sos:order.is_sos, problem:order.problem,
      address:order.address, road:order.site?.road??null, zone:est.zoneName, distanceKm:n.distance_km, brand:order.brand, callOut:est.callOut,
      ringUntil:until.toISOString(),
    },{
      kind:'call',
      title:order.service==='consult'?'Консультация по телефону':order.is_sos?`SOS · ${est.zoneName}`:`Заявка · ${est.zoneName}`,
      body:`${order.brand??'Грузовик'} · ${order.description??order.problem??''} · ${order.service==='consult'?'консультация':'выезд'} ${rub(est.callOut)}`.trim(),
      data:{orderId,ringUntil:until.toISOString()},
      ttlSeconds:Math.max(1,Math.floor(remainingMs/1000)),
    });
  }

  /** Recover only explicit pending markers written by this release. */
  async flushPendingPriorityCalls(limit=50) {
    if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new RangeError('Invalid delivery batch');
    const rows=await this.db.query<{id:string;sent_at:Date}>(
      `select d.id,d.sent_at from order_dispatch d join orders o on o.id=d.order_id
        join users u on u.id=d.performer_id
        where d.status='ringing' and d.priority_notify_pending and d.sent_at is not null and d.ring_until>$1
          and o.status='searching' and o.auction_until is null and u.status='active' and u.deleted_at is null
          and u.roles && array['master','tow','service']::text[]
        order by d.ring_until,d.id limit $2`,[this.now(),limit]);
    for(const row of rows)await this.deliverPriorityCall(row.id,row.sent_at);
  }

  /** Recover persisted queued invitations only; never restart an auction or create an order. */
  async resumeQueuedDispatch(limit=50) {
    if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new RangeError('Invalid recovery batch');
    const rows=await this.db.query<{id:string}>(
      `select o.id from orders o
         where o.status='searching' and o.auction_until is null and o.dispatch_started_at is not null
           and exists(select 1 from order_dispatch d where d.order_id=o.id and d.status='queued')
           and exists(select 1 from order_dispatch d where d.order_id=o.id and d.status in ('missed','declined','cancelled'))
           and not exists(select 1 from order_dispatch d where d.order_id=o.id and d.status in ('ringing','bidding'))
         order by o.dispatch_started_at,o.id limit $1`,[limit]);
    for(const row of rows)await this.ringNext(row.id,true);
  }

  /** Раз в пару секунд: истёкшие вызовы → пропущенные, звоним следующему */
  async tick() {
    const all = await this.settings.all();
    const cutoff = this.now();
    // Scan candidates without taking dispatch locks. Foreground accept takes
    // the performer lock first; use the same order before changing dispatch.
    const candidates = await this.db.query<{ performer_id: string }>(
      `select distinct performer_id from order_dispatch
        where status='ringing' and ring_until < $1 order by performer_id`, [cutoff]);
    let missedCount = 0;
    const missedOrders = new Set<string>();
    for (const candidate of candidates) {
      const performerId = candidate.performer_id;
      const result = await this.db.tx(async q => {
        await q.one('select user_id from performer_profiles where user_id=$1 for update', [performerId]);
        const rows = await q.query<{ order_id: string; priority_notify_pending:boolean }>(
          `update order_dispatch set status='missed', responded_at=$2
            where performer_id=$1 and status='ringing' and ring_until < $2 returning order_id,priority_notify_pending`,
          [performerId, cutoff]);
        if (!rows.length) return null;
        const attempted=rows.filter(row=>!row.priority_notify_pending).length;
        const p = attempted?await q.one<{ missed_in_row: number }>(
          'update performer_profiles set missed_in_row = missed_in_row + $2 where user_id=$1 returning missed_in_row',
          [performerId, attempted]):null;
        let released: Awaited<ReturnType<OrdersService['release']>> | null = null;
        if (p && p.missed_in_row >= all.dispatch.missedToOffline) {
          // A stale invitation cannot take a current job or timed break offline.
          const changed = await q.one(
            `update performer_profiles set line_status='offline'
              where user_id=$1 and line_status in ('online','on_call') returning user_id`, [performerId]);
          if (changed) released = await this.release(q, performerId, null);
        }
        return { rows, missedInRow: p?.missed_in_row ?? 0, released };
      });
      if (!result) continue;
      missedCount += result.rows.length;
      for (const row of result.rows)
        this.notifier.live([performerId], { type: 'call_missed', orderId: row.order_id });
      if (result.released) {
        await this.afterRelease(result.released);
        await this.notifier.notify([performerId], { type: 'line_status', lineStatus: 'offline' },
          { kind: 'normal', title: 'Вы не на линии', body: `Пропущено ${result.missedInRow} вызова подряд — заявки пока не приходят. Вернуться — одной кнопкой.`, data: {} });
      }
      for (const row of result.rows) missedOrders.add(row.order_id);
    }
    for (const orderId of missedOrders) await this.ringNext(orderId);
    // A consultation cannot be accepted or billed just because the owner is silent.
    await this.applyLineTimers();
    await this.resumeQueuedDispatch();
    await this.flushPendingPriorityCalls();
    await this.resumeStalledApprovals();
    return missedCount;
  }

  /**
   * Перерыв кончился — снова «Свободен». Рабочее время по графику кончилось — «Не на линии»,
   * и звонков нет, пока исполнитель сам не выйдет на линию.
   */
  private async applyLineTimers() {
    const back = await this.db.query<{ user_id: string }>(
      `update performer_profiles set line_status='online', busy_until=null where line_status='busy' and busy_until <= $1 returning user_id`, [this.now()]);
    for (const b of back) this.notifier.live([b.user_id], { type: 'line_status', lineStatus: 'online' });
    const scheduled = await this.db.query<{ user_id: string; schedule: any; off_schedule_until: string | null; line_status: string }>(
      `select user_id, schedule, off_schedule_until, line_status from performer_profiles
        where (schedule->>'on')::boolean and line_status in ('online','on_call')`);
    for (const p of scheduled) {
      if (slot(p.schedule, this.now(), p.off_schedule_until) !== 'off') continue;
      // The initial scan is only a candidate list. A manual override, new
      // schedule or accepted job may have changed since that read.
      const released = await this.db.tx(async q => {
        const current = await q.one<{schedule: any; off_schedule_until: string | null; line_status: string}>(
          'select schedule, off_schedule_until, line_status from performer_profiles where user_id=$1 for update',
          [p.user_id]);
        if (!current || !['online','on_call'].includes(current.line_status) ||
          slot(current.schedule, this.now(), current.off_schedule_until) !== 'off') return null;
        const changed = await q.one(
          `update performer_profiles set line_status='offline', off_schedule_until=null where user_id=$1 and line_status in ('online','on_call') returning user_id`,
          [p.user_id]);
        if (!changed) return null;
        return this.release(q, p.user_id, null);
      });
      if (!released) continue;
      await this.afterRelease(released);
      await this.notifier.notify([p.user_id], { type: 'line_status', lineStatus: 'offline' },
        { kind: 'normal', title: 'Рабочее время закончилось', body: 'Вы не на линии — заявки не приходят. Нужно поработать ещё — выйдите на линию вручную.', data: {} });
    }
  }


  /** Revalidate a live invitation before committing acceptance or choice.
   * Keep the quoted price and original route estimate; this is an access
   * and working-eligibility check, not a new ranking or tariff calculation.
   * Lock the user, profile and order in that order. */
  async lockEligiblePerformer(q:Queryable, performerId:string, orderId:string, cashDebtLimit:number) {
    const actor=await q.one<{roles:string[];status:string;deleted_at:Date|null}>(
      'select roles,status,deleted_at from users where id=$1 for share',[performerId]);
    if(!actor||actor.status!=='active'||actor.deleted_at)return false;
    const profile=await q.one<Candidate>(
      `select p.*,u.rating,u.status as user_status,
         (select coalesce(-sum(amount),0)::int from ledger_entries l
          where l.performer_id=p.user_id and l.kind in ('cash_commission','cash_commission_paid')) as cash_debt
        from performer_profiles p join users u on u.id=p.user_id
        where p.user_id=$1 for update of p`,[performerId]);
    const order=await q.one<any>('select * from orders where id=$1 for update',[orderId]);
    if(!profile||!order||order.status!=='searching')return false;
    const role=profile.kind==='ecu'?'master':profile.kind;
    if(!Array.isArray(actor.roles)||!actor.roles.includes(role)||profile.kind!==performerKindFor(order.service))return false;
    const excluded=await q.one<{blocked:boolean}>(
      `select exists(select 1 from performer_blocks where performer_id=$1 and client_id=$2
        union all select 1 from client_prefs where performer_id=$1 and client_id=$2 and pref='hide') as blocked`,
      [performerId,order.client_id]);
    if(excluded?.blocked||performerId===order.client_id||performerId===order.created_by)return false;
    return rankCandidates(order,[profile],{radiusKm:Infinity,maxCandidates:1,cashDebtLimit,now:this.now()}).length===1;
  }

  async accept(user: AuthUser, orderId: string) {
    const all=await this.settings.all();
    const res = await this.db.tx(async (q) => {
      if(!await this.lockEligiblePerformer(q,user.id,orderId,all.fees.cashDebtLimit))
        throw conflict('performer_ineligible','Предложение больше недоступно — обновите список');
      if (await this.hasUpcomingReservation(q, user.id))
        throw conflict('performer_reserved', 'У вас есть подтверждённая запись. Новый выезд пока нельзя принять.');
      const d = await q.one(
        `update order_dispatch set status='accepted', responded_at=$3
          where order_id=$1 and performer_id=$2 and status='ringing' and ring_until >= $3 returning *`,
        [orderId, user.id, this.now()],
      );
      if (!d) throw conflict('too_late', 'Заявку уже забрали или время вышло');
      const o = await q.one(
        `update orders set status='accepted', performer_id=$2, accepted_at=$3,
            call_out_amount = (estimate->>'callOut')::int
          where id=$1 and status='searching' returning *`,
        [orderId, user.id, this.now()],
      );
      if (!o) throw conflict('too_late', 'Заявку уже забрали');
      if (await this.busyWith(q, user.id, orderId)) throw conflict('busy', 'Сначала закройте текущую заявку');
      await q.query(`update order_dispatch set status='cancelled' where order_id=$1 and status in ('queued','ringing')`, [orderId]);
      await q.query(`update performer_profiles set line_status='on_job', missed_in_row=0 where user_id=$1`, [user.id]);
      await this.event(q, orderId, user.id, 'accepted', {});
      const others = await q.query<{ performer_id: string }>(
        `select performer_id from order_dispatch where order_id=$1 and status='cancelled' and performer_id<>$2`, [orderId, user.id]);
      return Object.assign(o, { _others: others.map((x) => x.performer_id), _released: await this.release(q, user.id, orderId) });
    });
    await this.afterRelease((res as any)._released);
    // Остальным приоритетным, кому звонила эта заявка, — закрыть вызов
    this.notifier.live((res as any)._others, { type: 'order', orderId, status: 'released' });
    const name = user.name ?? 'Исполнитель';
    await this.notifier.notify(await this.customerRecipients(res), { type: 'order', orderId, status: 'accepted' },
      { kind: 'normal', title: 'Заявку приняли', body: `${name} принял заявку №${res.number}`, data: { orderId } });
    await this.systemMessage(orderId, `${name} принял заявку. Чат открыт для всех участников.`);
    return this.view(user, orderId);
  }

  async decline(user: AuthUser, orderId: string) {
    const d = await this.db.one(
      `update order_dispatch set status='declined', responded_at=$3 where order_id=$1 and performer_id=$2 and status='ringing' returning id`,
      [orderId, user.id, this.now()],
    );
    if (!d) throw conflict('not_ringing', 'Вызов уже неактивен');
    await this.ringNext(orderId);
    return { ok: true };
  }

  async incoming(user: AuthUser) {
    return this.db.query(
      `select d.order_id, d.ring_until, d.distance_km, o.number, o.service, o.is_sos, o.problem, o.description, o.address,
              o.brand, o.estimate, o.night, o.group_trip, o.site->'road' as road
         from order_dispatch d join orders o on o.id = d.order_id
         join users u on u.id=d.performer_id
        where d.performer_id=$1 and d.status='ringing' and d.ring_until >= $2
          and o.status='searching' and o.auction_until is null
          and u.status='active' and u.deleted_at is null
          and u.roles && array['master','tow','service']::text[]
        order by d.sent_at,d.id`,
      [user.id, this.now()],
    );
  }

  /** Исполнитель отказался после принятия — заявка снова в поиск, без него */
  async drop(user: AuthUser, orderId: string, reason: string) {
    const o = await this.db.one(`select * from orders where id=$1`, [orderId]);
    if (!o) throw notFound();
    if (o.performer_id !== user.id) throw forbidden();
    if (!['accepted', 'en_route'].includes(o.status)) throw conflict('bad_status', 'На месте отказаться уже нельзя — закройте выезд с итогом');
    await this.db.tx(async (q) => {
      await this.guarded(q,
        `update orders set status='searching', performer_id=null, accepted_at=null, en_route_at=null, call_out_amount=null, auction_until=null,
            dispatch_started_at=$4
          where id=$1 and status=$2 and performer_id=$3`, [orderId, o.status, user.id, this.now()]);
      await q.query(`update bids set status='withdrawn' where order_id=$1 and status in ('active','chosen','lost')`, [orderId]);
      await q.query(`delete from order_dispatch where order_id=$1 and performer_id<>$2`, [orderId, user.id]);
      await q.query(`update order_dispatch set status='declined' where order_id=$1 and performer_id=$2`, [orderId, user.id]);
      await q.query(`update performer_profiles set line_status='online' where user_id=$1 and line_status='on_job'`, [user.id]);
      await this.event(q, orderId, user.id, 'performer_dropped', { reason });
    });
    // Start replacement discovery immediately. Optional chat/push side effects
    // must never strand an already-committed searching order if their transport
    // fails (for example during a brief chat_messages DB outage).
    await this.startDispatch(orderId, [user.id]);
    const current = await this.db.one<{ status: string }>(
      'select status from orders where id=$1', [orderId]);
    await this.systemMessage(orderId, 'Исполнитель отказался от заявки. Поиск замены запущен.')
      .catch((e) => console.warn('[order-drop chat]', (e as Error).message));
    // If discovery already exhausted all waves, the auction sent the final
    // no_performer notice. Do not follow it with a false "still searching".
    if (current?.status === 'searching') {
      await this.notifier.notify(await this.customerRecipients(o),
        { type: 'order', orderId, status: 'searching' },
        { kind: 'normal', title: 'Ищем другого исполнителя',
          body: `Исполнитель отказался от заявки №${o.number}. Поиск замены запущен.`,
          data: { orderId } })
        .catch((e) => console.warn('[order-drop notify]', (e as Error).message));
    }
    // The former performer no longer has ACL to the replacement's full
    // order view; a minimal acknowledgement is both correct and private.
    return { ok: true, orderId, status: current?.status ?? 'searching' };
  }

  // Статусы ----------------------------------------------------------------

  async performerStep(user: AuthUser, orderId: string, action: 'depart' | 'arrive' | 'start_work') {
    const o = await this.mustBePerformer(user, orderId);
    if (o.service === 'consult') throw bad('consult_no_trip', 'Это консультация по телефону — выезда нет. Закройте её с подсказкой.');
    const to = transition(o.status, action, 'performer');
    if (action === 'start_work' && o.service === 'tow' && o.continuation_of) {
      const source = await this.db.one<{status:string}>('select status from orders where id=$1',[o.continuation_of]);
      if (source && !['completed','cancelled','no_performer'].includes(source.status))
        throw conflict('vehicle_still_in_work', 'Машина ещё у мастера. Эвакуатор может прибыть и ожидать, но не начинать погрузку');
    }
    const col = { depart: 'en_route_at', arrive: 'arrived_at', start_work: 'work_started_at' }[action];
    const text = { depart: 'Исполнитель выехал', arrive: 'Исполнитель на месте', start_work: 'Исполнитель начал работу' }[action];
    const checkSource = action === 'start_work' && o.service === 'tow' && !!o.continuation_of;
    const message = await this.db.tx(async q => {
      const params = [orderId, to, o.status, user.id, this.now()];
      await this.guarded(q, `update orders set status=$2, ${col}=$5
        where id=$1 and status=$3 and performer_id=$4${checkSource ?
          " and not exists(select 1 from orders source where source.id=$6::uuid and source.status not in ('completed','cancelled','no_performer'))" : ''}`,
        checkSource ? [...params, o.continuation_of] : params);
      await this.event(q, orderId, user.id, action, {});
      return q.one(
        `insert into chat_messages(order_id, sender_id, kind, body) values ($1, null, 'system', $2)
          returning id, order_id, sender_id, kind, body, created_at`, [orderId, text]);
    });
    // The durable state, audit and chat agree even if realtime delivery fails.
    // A reconnect can read the stored state and message; do not report a
    // committed transition as failed just because a transport was unavailable.
    try {
      this.notifier.live(await this.participants(orderId), { type: 'chat', message });
    } catch (e) {
      console.warn('[order-step chat delivery]', (e as Error).message);
    }
    try {
      await this.notifier.notify(await this.customerRecipients(o), { type: 'order', orderId, status: to },
        { kind: 'normal', title: text, body: `Заявка №${o.number}`, data: { orderId } });
    } catch (e) {
      console.warn('[order-step notify]', (e as Error).message);
    }
    return this.view(user, orderId);
  }

  /** Разбивка суммы за работу на этот момент: время с отметки «на месте» × цена часа, ожидание, расходники.
   *  Пока заявка на подтверждении — время заморожено на моменте, когда мастер отправил сумму. */
  async billFor(o: any, extras: Extra[], at = this.now()) {
    const all = await this.settings.all();
    // Клиент спорит только с расходниками — время уже отработано и не пересчитывается
    const frozen = (o.status === 'awaiting_confirmation' || o.bill?.disputed) && o.bill?.end ? new Date(o.bill.end) : null;
    const end = frozen ?? at;
    let waitMinutes = Number(o.wait_minutes ?? 0);
    if (o.wait_started_at && !frozen) waitMinutes += Math.max(1, Math.round((end.getTime() - new Date(o.wait_started_at).getTime()) / 60_000));
    const p = o.performer_id ? await this.db.one<{ extras: any }>('select extras from performer_profiles where user_id=$1', [o.performer_id]) : null;
    // Время идёт с отметки «Я на месте» — так договорились до вызова; «Начал работу» на сумму не влияет
    const from = o.arrived_at ?? o.work_started_at;
    const workMinutes = from ? Math.max(0, Math.floor((end.getTime() - new Date(from).getTime()) / 60_000)) : null;
    const bill = billWork({
      hour: o.service === 'tow' ? null : o.estimate?.hour ?? null, step: Number(all.pricing.billingStepMinutes ?? 60),
      workMinutes, waitMinutes, waitRate: p?.extras?.waitRate ?? null, extras,
    });
    return { ...bill, end: end.toISOString() };
  }

  /** Мастер закрывает выезд. Сумму за работу он не вводит: она идёт по таймеру и цене часа, о которой договорились заранее.
   *  Сверху — только расходники и запчасти отдельными строками, клиент видит каждую. */
  async proposeAmount(user: AuthUser, orderId: string, p: { extras?: Extra[]; result?: 'solved' | 'cause_found' | 'not_found'; note?: string }) {
    const o = await this.mustBePerformer(user, orderId);
    if (o.service === 'consult') throw bad('consult_fixed', 'Цена консультации фиксированная. Закройте её с подсказкой.');
    if(await this.db.one(
      "select 1 from order_unilateral_closures where order_id=$1 and status in ('pending_client','disputed')",[orderId]))
      throw conflict('emergency_quote_frozen','После аварийной сдачи расчёт не редактируется без модерации');
    const to = transition(o.status, 'propose_amount', 'performer');
    if (['cause_found', 'not_found'].includes(p.result ?? '') && (p.note?.trim().length ?? 0) < 10)
      throw bad('result_reason_required', 'Напишите, почему неисправность нельзя устранить на месте (не меньше 10 символов)');
    const extras = (p.extras ?? []).map((x) => ({ name: x.name.trim(), amount: x.amount })).filter((x) => x.name && x.amount > 0);
    if (extras.some((x) => !Number.isInteger(x.amount))) throw bad('bad_amount', 'Сумма — целое число копеек');
    const bill = await this.billFor(o, extras);
    await this.guarded(this.db,
      `update orders set status=$2, work_amount=$3, bill=$9, amount_proposed_at=$6, amount_confirmed_at=null,
         wait_minutes=$10, wait_started_at=null,
         result=coalesce($4,result), result_note=coalesce($5,result_note) where id=$1 and status=$7 and performer_id=$8`,
      [orderId, to, bill.total, p.result ?? null, p.note ?? null, this.now(), o.status, user.id, bill, bill.waitMinutes],
    );
    const m = this.money({ ...o, work_amount: bill.total });
    await this.event(this.db, orderId, user.id, 'amount_proposed', { workAmount: bill.total, total: m.total, result: p.result, bill });
    const parts = [
      bill.units ? `работа ${hoursText(bill.units, bill.step)} × ${rub(bill.hour!)}/ч = ${rub(bill.time)}` : null,
      bill.wait ? `ожидание ${bill.waitMinutes} мин ${rub(bill.wait)}` : null,
      ...bill.extras.map((x) => `${x.name} ${rub(x.amount)}`),
    ].filter(Boolean).join(', ');
    await this.systemMessage(orderId, 'Исполнитель завершил работы. Клиенту отправлен подробный расчёт для подтверждения в заявке.');
    await this.notifier.notify(await this.customerRecipients(o), { type: 'order', orderId, status: to },
      { kind: 'normal', title: 'Подтвердите сумму', body: `Заявка №${o.number}: ${rub(m.total)}`, data: { orderId } });
    return this.view(user, orderId);
  }

  /** Мастер закрывает консультацию: подсказка обязательна — она перейдёт следующему мастеру, если понадобится выезд */
  async finishConsult(user: AuthUser, orderId: string, h: ConsultHint) {
    const o = await this.mustBePerformer(user, orderId);
    if (o.service !== 'consult') throw bad('not_consult', 'Это не консультация');
    const to = transition(o.status, 'finish_consult', 'performer');
    if (!h.hints.length) throw bad('need_hint', 'Отметьте хотя бы одно подозрение — без него консультацию не закрыть');
    await this.guarded(this.db,
      `update orders set status=$2, work_amount=0, amount_proposed_at=$3, result='consult', consult_hint=$4 where id=$1 and status=$5 and performer_id=$6`,
      [orderId, to, this.now(), h, o.status, user.id]);
    // Разговор окончен — мастер снова свободен, пока клиент нажимает «Вопрос решён»
    await this.db.query(`update performer_profiles set line_status='online' where user_id=$1 and line_status='on_job'`, [user.id]);
    await this.event(this.db, orderId, user.id, 'consult_finished', h);
    const m = this.money(o);
    await this.systemMessage(orderId, `Мастер завершил консультацию. Подозрение: ${h.hints.join(', ')}${h.note ? ` — ${h.note}` : ''}. ` +
      `Нажмите «Вопрос решён» (${rub(m.total)}) или «Нужен выезд» — подсказка перейдёт мастеру на выезде.`);
    await this.notifier.notify(await this.customerRecipients(o), { type: 'order', orderId, status: to },
      { kind: 'normal', title: 'Консультация завершена', body: `Подозрение: ${h.hints.join(', ')}`, data: { orderId } });
    return this.view(user, orderId);
  }

  async confirmAmount(user: AuthUser, orderId: string, expectedTotal?: number, points = 0) {
    const o = await this.mustBeClient(user, orderId);
    const to = transition(o.status, 'confirm_amount', 'client');
    const m = this.money(o);
    let used = 0;
    if (expectedTotal != null && expectedTotal !== m.total) throw conflict('amount_changed', 'Сумма изменилась — проверьте заново');
    await this.db.tx(async (q) => {
      // Serialize acceptance/disagreement and preserve the quoted version.
      const locked = await q.one<any>('select * from orders where id=$1 for update',[orderId]);
      if(!locked||locked.status!=='awaiting_confirmation')
        throw conflict('state_changed','Заявка изменилась — обновите экран');
      await this.assertCustomerInTx(q, user, locked);
      const unilateral = await q.one<any>(
        'select * from order_unilateral_closures where order_id=$1 for update',[orderId]);
      if(unilateral){
        // A fleet driver may submit a request, but cannot accept the owner's
        // final emergency bill merely by being its creator.
        if(user.id!==locked.client_id)
          throw forbidden('Аварийную работу и сумму подтверждает владелец автопарка');
        if(unilateral.status!=='pending_client')
          throw conflict('emergency_under_review','Аварийное завершение уже оспорено или обработано');
        if(expectedTotal==null || expectedTotal!==Number(unilateral.quote_total) ||
          new Date(unilateral.quote_at).getTime()!==new Date(locked.amount_proposed_at).getTime() ||
          Number(unilateral.work_amount)!==Number(locked.work_amount) ||
          Number(unilateral.quote_total)!==this.money(locked).total ||
          Number(unilateral.quote_total)!==m.total)
          throw conflict('emergency_quote_changed','Проверьте окончательную сумму и подтвердите её явно');
      }
      // Бонусы клиента списываются сами в момент подтверждения
      const bonus = await q.one<{ b: number }>('select coalesce(sum(amount),0)::int b from bonus_entries where user_id=$1', [o.client_id]);
      const use = Math.min(bonus?.b ?? 0, m.total);
      if (use > 0) {
        await q.query('update orders set discount_amount = discount_amount + $2, discount_reason = coalesce(discount_reason, $3) where id=$1', [orderId, use, 'Бонусы']);
        await q.query(`insert into bonus_entries(user_id, amount, kind, order_id, note) values ($1,$2,'use',$3,'Списано за заявку')`, [o.client_id, -use, orderId]);
      }
      used = use;
      // Баллы — по выбору клиента: сколько вписал, но не больше половины сервисного сбора и остатка
      const pts = this.referral ? await this.referral.spendClientFee(q, o, m.clientFee, points) : 0;
      used += pts;
      // Подтверждаем ровно ту сумму, что видел клиент: если мастер успел её поменять — конфликт
      await this.guarded(q, `update orders set status=$2, amount_confirmed_at=$3, completed_at=$3
          where id=$1 and status='awaiting_confirmation' and work_amount is not distinct from $4 and performer_id=$5`,
        [orderId, to, this.now(), o.work_amount, o.performer_id]);
      // Serialize availability with acceptance/dispatch, which locks the same
      // performer profile row. Recheck *after* acquiring the row lock: otherwise
      // a concurrent new trip could be overwritten to "online" by old approval.
      await q.one('select user_id from performer_profiles where user_id=$1 for update',
        [o.performer_id]);
      if(!(await this.busyWith(q,o.performer_id,orderId)))
        await q.query(`update performer_profiles set line_status='online' where user_id=$1 and line_status='on_job'`, [o.performer_id]);
      if(unilateral){
        await q.query(
          "update order_unilateral_closures set status='accepted',answered_at=$2,answered_by=$3 "+
          "where order_id=$1 and status='pending_client'",
          [orderId,this.now(),user.id]);
        await this.event(q,orderId,user.id,'emergency_client_accepted',{quoteTotal:unilateral.quote_total});
      }
      await this.event(q, orderId, user.id, 'amount_confirmed', { total: m.total, method: o.payment_method });
      await this.payments.onConfirmed({ ...o, status: to, discount_amount: Number(o.discount_amount ?? 0) + used }, q);
      await this.referral?.afterOrder(q, { ...o, status: to }, m.amount);
    });
    // The order and capture-intent transaction MUST commit before bank IO.
    // A transport failure leaves the durable intent for manual/provider reconciliation.
    await this.payments.processWorkPaymentForOrder(orderId)
      .catch((e) => console.error('[order-work-payment-create]', e));
    await this.payments.processCaptureForOrder(orderId)
      .catch((e) => console.error('[order-capture]', e));
    await this.systemMessage(orderId, 'Клиент подтвердил расчёт. Детали сумм и комиссий доступны каждой стороне в своём кабинете.');
    await this.notifier.notify([o.performer_id], { type: 'order', orderId, status: to },
      { kind: 'normal', title: 'Сумма подтверждена', body: `Заявка №${o.number}: клиент подтвердил работу`, data: { orderId } });
    return this.view(user, orderId);
  }

  async disputeAmount(user: AuthUser, orderId: string, reason: string) {
    const o = await this.mustBeClient(user, orderId);
    const unusual = await this.db.one<{status:string}>(
      'select status from order_unilateral_closures where order_id=$1',[orderId]);
    if(unusual)
      throw conflict('use_emergency_dispute','Аварийное завершение оспаривается отдельно, без возврата мастера в работу');
    const to = transition(o.status, 'dispute_amount', 'client');
    await this.db.tx(async q => {
      await this.assertCustomerInTx(q, user, o);
      await this.guarded(q, `update orders set status=$2, bill = case when bill is null then null else bill || '{"disputed":true}'::jsonb end
        where id=$1 and status='awaiting_confirmation'`, [orderId, to]);
      await this.event(q, orderId, user.id, 'amount_disputed', { reason });
    });
    await this.systemMessage(orderId, `Клиент не согласен с расходниками: ${reason}. Время работы не меняется — исправьте строки расходников или позовите поддержку.`);
    await this.onDispute?.({ userId: user.id, orderId, text: reason, targetId: o.performer_id, title: `Не согласен с суммой по заявке №${o.number}` });
    await this.notifier.notify([o.performer_id], { type: 'order', orderId, status: to },
      { kind: 'normal', title: 'Клиент не согласен с суммой', body: reason, data: { orderId } });
    return this.view(user, orderId);
  }

  async cancel(user: AuthUser, orderId: string, reason: string) {
    const o = await this.mustSee(user, orderId);
    const actor = this.actorOf(user, o);
    if (actor === 'performer') throw bad('use_drop', 'Исполнитель отказывается от заявки кнопкой «Не смогу приехать»');
    if (!actor) throw forbidden();
    if(await this.db.one(
      "select 1 from order_unilateral_closures where order_id=$1 and status in ('pending_client','disputed')",[orderId]))
      throw conflict('emergency_requires_review','Аварийное завершение нельзя отменить без рассмотрения обращения');
    transition(o.status, 'cancel', actor);
    // Fail closed on the 100% halfway tier: the current location endpoint stores
    // only the last point, and dispatch distance is not a verified travelled route.
    // Comparing those two numbers can jump straight to 100% after a GPS glitch.
    // Until timestamped route evidence is available, en-route cancellations use
    // the conservative 50% tier; explicitly confirmed arrival remains 100%.
    const stage = cancelStage(o.status);
    const scale = (await this.settings.get('cancel')).scale;
    const m = this.money(o);
    const splitInfo = cancelSplit(scale, stage, m.callOut, cappedPct(m.callOut, Number(o.client_fee_pct)));
    const invited = (await this.db.query<{ performer_id: string }>(
      `select performer_id from order_dispatch where order_id=$1 and status in ('queued','ringing','bidding')`, [orderId])).map((x) => x.performer_id);
    await this.db.tx(async (q) => {
      await this.assertCustomerInTx(q, user, o);
      await this.guarded(q, `update orders set status='cancelled', cancelled_at=$5, cancelled_by=$2, cancel_reason=$3, cancel_stage=$4
          where id=$1 and status=$6 and performer_id is not distinct from $7`,
        [orderId, user.id, reason, stage, this.now(), o.status, o.performer_id]);
      await q.query(`update order_dispatch set status='cancelled' where order_id=$1 and status in ('queued','ringing','bidding')`, [orderId]);
      await q.query(`update bids set status='withdrawn' where order_id=$1 and status='active'`, [orderId]);
      if (o.performer_id) await q.query(`update performer_profiles set line_status='online' where user_id=$1 and line_status='on_job'`, [o.performer_id]);
      // Preserve an audit summary of accepted samples available at the
      // moment of cancellation, without disclosing raw coordinates to clients.
      // A count alone is not evidence of travelled road distance.
      const gpsAudit = o.status === 'en_route'
        ? await q.one<any>(`select count(*)::int as samples,
            min(received_at) as first_at, max(received_at) as last_at
            from performer_route_samples where order_id=$1 and performer_id=$2 and accepted=true and received_at >= now() - interval '30 days'`, [orderId, o.performer_id])
        : null;
      // Persist why the financial tier was selected. An en-route order has
      // no verified route-progress evidence yet, regardless of the last GPS.
      // This record is for disputes and audit, not a claim of GPS verification.
      const stageEvidence = o.status === 'en_route'
        ? { source: 'status_only', gpsVerified: false, routeHalfVerified: false,
            sampleCount: Number(gpsAudit?.samples ?? 0),
            firstSampleAt: gpsAudit?.first_at ?? null,
            lastSampleAt: gpsAudit?.last_at ?? null,
            note: 'GPS samples are not verified route progress' }
        : o.status === 'arrived'
          ? { source: 'performer_arrival_action', gpsVerified: false,
              routeHalfVerified: false, note: 'Arrival was manually declared' }
          : { source: 'order_status', gpsVerified: false, routeHalfVerified: false };
      await this.event(q, orderId, user.id, 'cancelled',
        { reason, stage, ...splitInfo, stageEvidence });
      await this.payments.onCancelled({ ...o, status: 'cancelled' }, stage, q);
    });
    // Cancellation's provider operation runs strictly after this transaction.
    await this.payments.processCancellationForOrder(orderId)
      .catch((e) => console.error('[cancel-bank-action]', e));
    this.notifier.live(invited, { type: 'order', orderId, status: 'cancelled' });
    await this.systemMessage(orderId, `Заявка отменена: ${reason}`);
    await this.notifier.notify([...await this.customerRecipients(o), o.performer_id].filter((x) => x && x !== user.id), { type: 'order', orderId, status: 'cancelled' },
      { kind: 'normal', title: 'Заявка отменена', body: `№${o.number}: ${reason}`, data: { orderId } });
    return this.view(user, orderId);
  }

  async retry(user: AuthUser, orderId: string) {
    const o = await this.mustBeClient(user, orderId);
    transition(o.status, 'retry', 'client');
    // A failed cleanup must not leave a customer-facing "searching" order
    // with stale invitations/bids or without the immutable retry event.
    // Re-dispatch starts only after the reset has committed.
    await this.db.tx(async (q) => {
      await this.assertCustomerInTx(q, user, o);
      await this.guarded(q, `update orders set status='searching', auction_until=null, sos_dispatch_stage=0, dispatch_started_at=$2 where id=$1 and status='no_performer'`, [orderId, this.now()]);
      await q.query(`delete from order_dispatch where order_id=$1`, [orderId]);
      await q.query(`update bids set status='withdrawn' where order_id=$1 and status='active'`, [orderId]);
      await this.event(q, orderId, user.id, 'retry', {});
    });
    await this.startDispatch(orderId);
    return this.view(user, orderId);
  }

  /** Сколько с кого: выезд + работа + сбор */
  money(o: any) {
    const callOut: number = o.call_out_amount ?? o.estimate?.callOut ?? 0;
    const work: number = o.work_amount ?? 0;
    const amount = callOut + work;
    const clientFee = cappedPct(amount, Number(o.client_fee_pct ?? 0));
    // Скидка и бонусы — за счёт площадки, не больше суммы заявки
    const discount = Math.min(Number(o.discount_amount ?? 0), amount + clientFee);
    return { callOut, work, amount, clientFee, discount, total: amount + clientFee - discount };
  }

  /** Viewer-scoped monetary data; the performer's price excludes the client surcharge. */
  async moneyForViewer(o: any, actor: Actor | null) {
    const full = this.money(o);
    if (actor === 'client' || actor === 'admin') return full;
    const base = { callOut: full.callOut, work: full.work, amount: full.amount, total: full.amount };
    if (actor !== 'performer') return base;
    const fees = await this.settings.get('fees');
    const worker = await this.db.one<{ is_priority: boolean }>(
      'select is_priority from performer_profiles where user_id=$1', [o.performer_id]);
    const rate = commissionPct(fees, {
      isPriority: !!worker?.is_priority,
      overridePct: o.commission_pct_override == null ? null : Number(o.commission_pct_override),
      // Eligibility for the general free-fee period belongs to the order
      // creation date, not to a later amount-confirmation day.
      at: o.created_at ? new Date(o.created_at) : this.now(),
    });
    // The agent's compensation is capped at 5 000 ₽ per side of an order.
    // The client fee already uses cappedPct above: the worker-visible payout
    // must apply the SAME approved cap, even on expensive repairs.
    const commission = cappedPct(full.amount, rate);
    const pointsCommission = Math.min(commission, Math.max(0, Number(o.points_commission ?? 0)));
    return { ...base, commission, commissionPct: rate,
      pointsCommission, payout: full.amount - commission + pointsCommission,
      // Cash is physically received by the worker; the receipt amount is required
      // to prevent undercollection. This does NOT expose the customer's fee split.
      cashToCollect: o.payment_method === 'cash' ? full.total : undefined };
  }

  // Просмотр ---------------------------------------------------------------

  /**
   * A driver's creator_id is NOT a perpetual right to a former employer's
   * orders. Read the live owner/vehicle assignment from PostgreSQL instead.
   * No order without a vehicle can be read after the driver leaves that fleet.
   */
  private liveDriverLink(alias: string, userParam: string) {
    return `exists (select 1 from users u join vehicles v
      on v.owner_id=u.owner_id and v.driver_id=u.id
      where u.id=${userParam} and 'driver'=any(u.roles)
        and u.owner_id=${alias}.client_id
        and (${alias}.vehicle_id is null or v.id=${alias}.vehicle_id))`;
  }

  /** For financial/status changes, the live driver/car link is locked until COMMIT. */
  private async assertCustomerInTx(q: Queryable, user: AuthUser, o: any) {
    if (o.client_id === user.id || user.roles.includes('admin') ||
        user.roles.includes('moderator')) return;
    if (o.created_by !== user.id) throw forbidden('Это не ваша заявка');
    const linked = await q.one<{ok:number}>(`select 1 as ok from users u
      join vehicles v on v.owner_id=u.owner_id and v.driver_id=u.id
      where u.id=$1 and u.owner_id=$2 and 'driver'=any(u.roles)
        and ($3::uuid is null or v.id=$3)
      limit 1 for share of v`, [user.id, o.client_id, o.vehicle_id]);
    if (!linked) throw forbidden('Вы больше не закреплены за машиной этой заявки');
  }

  actorOf(user: AuthUser, o: any): Actor | null {
    if (user.roles.includes('admin') || user.roles.includes('moderator')) return 'admin';
    if (o.client_id === user.id) return 'client';
    // Deliberately fail closed for a raw order row without an evaluated ACL.
    // mustSee() supplies this value in the same SQL snapshot as the order.
    if (o.created_by === user.id && o.current_driver_access === true) return 'client';
    if (o.performer_id === user.id) return 'performer';
    return null;
  }

  /** Only the *currently* assigned driver receives order and chat broadcasts. */
  private async customerRecipients(o: any): Promise<string[]> {
    if (!o.created_by || o.created_by === o.client_id) return [o.client_id];
    const current = await this.db.one<{ ok: number }>(
      `select 1 as ok from orders order_row where order_row.id=$1
         and order_row.created_by=$2 and ${this.liveDriverLink('order_row','$2')} limit 1`,
      [o.id, o.created_by]);
    return current ? [o.client_id, o.created_by] : [o.client_id];
  }

  /** Authorized owner plus the driver currently assigned to this order's car. */
  async customerRecipientsForOrder(orderId: string): Promise<string[]> {
    const order = await this.db.one<{id:string;client_id:string;created_by:string}>(
      'select id,client_id,created_by from orders where id=$1', [orderId]);
    return order ? this.customerRecipients(order) : [];
  }

  /** A GPS broadcast is more restrictive than an ordinary order notification.
   * Check the committed sample, current assignment, journey and live recipients
   * together. A concurrent newer sample supersedes this one. This is a read
   * snapshot, not an atomic guarantee against revocation after socket send. */
  async gpsBroadcastRecipients(performerId: string, receivedAt: Date) {
    return this.db.query<{id:string;client_id:string;driver_id:string|null}>(
      `select o.id,o.client_id,
        case when driver.id is not null and ${this.liveDriverLink('o','driver.id')}
          then driver.id else null end as driver_id
        from orders o
        join performer_profiles p on p.user_id=o.performer_id
        join users worker on worker.id=o.performer_id
        join users owner on owner.id=o.client_id
        left join users driver on driver.id=o.created_by and driver.id<>o.client_id
          and driver.status='active' and driver.deleted_at is null
        where o.performer_id=$1 and p.location_at=$2::timestamptz
          and o.status in ('accepted','en_route') and o.service<>'consult'
          and o.accepted_at is not null and p.location_at>=o.accepted_at
          and worker.status='active' and worker.deleted_at is null
          and worker.roles && '{master,tow,service}'::text[]
          and owner.status='active' and owner.deleted_at is null and 'client'=any(owner.roles)`,
      [performerId,receivedAt]);
  }

  /** Current profile GPS is not historical order data. Keep it out of old
   * orders, consultation/candidate views and revoked customer access. */
  private async currentOrderGps(orderId: string, performerId: string, viewerId: string) {
    return this.db.one<{lat:number;lng:number;location_at:string}>(
      `select p.lat,p.lng,p.location_at from orders o
        join performer_profiles p on p.user_id=o.performer_id
        join users worker on worker.id=o.performer_id
        join users viewer on viewer.id=$3
        join users owner on owner.id=o.client_id
        where o.id=$1 and o.performer_id=$2 and o.status in ('accepted','en_route')
          and o.service<>'consult'
          and p.location_at is not null and o.accepted_at is not null
          and p.location_at>=o.accepted_at
          and worker.status='active' and worker.deleted_at is null
          and worker.roles && '{master,tow,service}'::text[]
          and viewer.status='active' and viewer.deleted_at is null
          and (viewer.roles && '{admin,moderator}'::text[]
            or (owner.status='active' and owner.deleted_at is null and 'client'=any(owner.roles)
              and (viewer.id=o.client_id or (viewer.id=o.created_by and ${this.liveDriverLink('o','viewer.id')}))))`,
      [orderId,performerId,viewerId]);
  }

  async participants(orderId: string) {
    const o = await this.db.one<any>(
      `select o.client_id,
        case when o.created_by=o.client_id or ${this.liveDriverLink('o','o.created_by')}
          then o.created_by else null end as created_by,
        o.performer_id from orders o where o.id=$1`, [orderId]);
    return o ? [...new Set([o.client_id, o.created_by, o.performer_id].filter(Boolean))] as string[] : [];
  }

  async mustSee(user: AuthUser, orderId: string) {
    const o = await this.db.one<any>(
      `select o.*, (o.created_by=$2 and ${this.liveDriverLink('o','$2')}) as current_driver_access
         from orders o where o.id=$1`, [orderId, user.id]);
    if (!o) throw notFound('Заявка не найдена');
    if (this.actorOf(user, o)) return o;
    // Исполнитель, которому сейчас «звонит» заявка, видит её без контактов
    const ringing = await this.db.one(`select 1 from order_dispatch where order_id=$1 and performer_id=$2 and status in ('ringing','bidding')`, [orderId, user.id]);
    if (ringing) return o;
    throw forbidden();
  }

  async view(user: AuthUser, orderId: string) {
    const o = await this.mustSee(user, orderId);
    const actor = this.actorOf(user, o);
    const unilateral = actor ? await this.db.one<any>(
      'select order_id,reason,note,quote_total,status,created_at,answered_at,answer_reason '+
      'from order_unilateral_closures where order_id=$1',[orderId]) : null;
    const performer = o.performer_id
      ? await this.db.one<any>(
          `select u.id, u.name, u.rating::float as rating, u.rating_count, p.car, p.kind, (p.extras->>'waitRate')::int as wait_rate
             from users u left join performer_profiles p on p.user_id=u.id where u.id=$1`, [o.performer_id])
      : null;
    const client = actor === 'performer' || actor === 'admin'
      ? await this.db.one(`select id, name, company_name, rating::float as rating, rating_count from users where id=$1`, [o.client_id])
      : null;
    const vehicle = o.vehicle_id ? await this.db.one('select brand, model, year, plate, trailer_plate from vehicles where id=$1', [o.vehicle_id]) : null;
    const events = actor ? await this.db.query('select type, data, actor_id, created_at from order_events where order_id=$1 order by id', [orderId]) : [];
    const latestAbsence = o.status === 'no_performer' && actor === 'client'
      ? [...events].reverse().find((event: any) => event.type === 'no_performer')?.data?.absenceReason
      : null;
    const absenceReason = ['not_connected', 'temporarily_unavailable', 'no_response', 'offers_withdrawn'].includes(latestAbsence)
      ? latestAbsence : 'unknown';
    // Cancellation terms are snapshotted in the immutable order event at the
    // moment of cancellation. Never recompute them from today's admin tariffs.
    const cancelEvent = o.status === 'cancelled'
      ? [...events].reverse().find((event: any) => event.type === 'cancelled')
      : null;
    const cancelBreakdown = cancelEvent?.data && typeof cancelEvent.data === 'object'
      ? {
          stage: cancelEvent.data.stage,
          share: cancelEvent.data.share,
          toPerformer: cancelEvent.data.toPerformer,
          platformKeeps: cancelEvent.data.platformKeeps,
          refund: cancelEvent.data.refund,
          stageEvidence: cancelEvent.data.stageEvidence ?? null,
        }
      : null;
    // Payment truth comes from the payment ledger, not the cancellation estimate.
    // Do not expose provider identifiers or bank internals to the performer.
    const cancellationPayment = o.status === 'cancelled' && (actor === 'client' || actor === 'admin')
      ? await this.db.one<any>(
          `select p.status as payment_status, p.total as payment_total,
                  p.refunded_amount as refunded_amount,
                  c.status as operation_status, c.action as operation_action,
                  c.amount_to_capture as amount_to_capture,
                  c.refunded_amount as planned_refund
             from payments p
             left join payment_cancel_intents c on c.payment_id=p.id
            where p.order_id=$1 and p.kind='call_out'
            order by p.created_at desc limit 1`, [orderId])
      : null;
    const caseRootId = o.case_root_id ?? o.id;
    // The combined customer invoice is visible to the customer/admin only:
    // a performer sees exclusively the price of their own contract.
    const caseRows = actor === 'client' || actor === 'admin'
      ? await this.db.query<any>(
          `select id, number, status, service, result, result_note, continuation_of, estimate,
                  call_out_amount, work_amount, client_fee_pct, discount_amount
             from orders where id=$1 or case_root_id=$1 order by created_at, number`, [caseRootId])
      : [];
    const caseBookings = actor === 'client' || actor === 'admin'
      ? await this.db.query<any>(
          `select b.id, b.number, b.status, b.need, b.amount, b.client_fee, b.discount, b.from_order_id
             from service_bookings b left join orders step on step.id=b.from_order_id
            where b.case_root_id=$1 or step.id=$1 or step.case_root_id=$1
            order by b.created_at, b.number`, [caseRootId])
      : [];
    const caseEcuReferrals = actor === 'client' || actor === 'admin'
      ? await this.db.query(
          'select h.id,h.number,h.state,h.selected_at,h.selected_performer_id,'+
          'i.ordinal as stage_no from ecu_handoffs h left join case_stage_index i'+
          " on i.root_order_id=h.root_order_id and i.source_kind='ecu' and i.source_id=h.id"+
          ' where h.root_order_id=$1 order by h.created_at,h.number',[caseRootId])
      : [];
    const caseServiceStages = caseBookings.map((b: any) => ({
      id: b.id, number: b.number, status: b.status, need: b.need,
      confirmedTotal: b.status === 'closed' ? Math.max(0, Number(b.amount ?? 0) + Number(b.client_fee ?? 0) - Number(b.discount ?? 0)) : null,
    }));
    const caseSteps = caseRows.map((step: any) => ({
      id: step.id, number: step.number, service: step.service, status: step.status,
      result: step.result, resultNote: step.result_note, money: this.money(step),
    }));
    const caseConfirmedTotal = caseRows.filter((step: any) => step.status === 'completed')
      .reduce((sum: number, step: any) => sum + this.money(step).total, 0)
      + caseServiceStages.reduce((sum: number, stage: any) => sum + (stage.confirmedTotal ?? 0), 0);
    const consultBack = o.service === 'consult' ? (await this.settings.get('pricing')).consult : null;
    const dispatchSettings = o.status === 'searching' ? await this.settings.get('dispatch') : null;
    const searchStages = dispatchSettings ? this.auction.stages(o,dispatchSettings) : null;
    const searchStage = searchStages ? {
      wave: Math.min(Number(o.sos_dispatch_stage??0)+1,searchStages.length),
      waves: searchStages.length, verifiedRoadEta: true,
      maxRoadEtaMinutes: searchStages[Math.min(Number(o.sos_dispatch_stage??0),searchStages.length-1)].maxRoadEtaMinutes,
    } : null;
    const search = o.status === 'searching'
      ? await this.db.one<{ candidates: number; offers: number }>(
          `select (select count(*)::int from order_dispatch where order_id=$1 and status in ('bidding','ringing','queued')) as candidates,
                  (select count(*)::int from bids where order_id=$1 and status='active') as offers`, [orderId])
      : null;
    return {
      id: o.id, number: o.number, status: o.status as OrderStatus,
      absenceReason: o.status === 'no_performer' && actor === 'client' ? absenceReason : undefined,
      statusLabel: unilateral?.status==='pending_client' ? 'Работа сдана · ожидаем клиента'
        : unilateral?.status==='disputed' ? 'Работа сдана · разбирательство'
        : statusLabels[o.status as OrderStatus],
      unilateralCanApprove: !!unilateral && user.id===o.client_id,
      unilateralClosure: unilateral ? {
        status: unilateral.status, reason: unilateral.reason, note: unilateral.note,
        quoteTotal: unilateral.quote_total, createdAt: unilateral.created_at,
        answeredAt: unilateral.answered_at, answerReason: unilateral.answer_reason
      } : null,
      service: o.service, isSos: o.is_sos, problem: o.problem, description: o.description,
      address: o.address, lat: o.lat, lng: o.lng, zoneId: o.zone_id, locationRegion: o.location_region ?? null,
      night: o.night, groupTrip: o.group_trip, verifiedOnly: !!o.verified_only, tier: o.tier,
      brand: o.brand, model: o.model, year: o.year, vehicleId: o.vehicle_id, vehicle, garageTrailerId:o.garage_trailer_id??null, trailer:o.trailer_snapshot??null, estimate: o.estimate, paymentMethod: o.payment_method,
      auction: o.status === 'searching' && !!o.auction_until, auctionUntil: o.auction_until, autoPick: !!o.auto_pick && !o.is_sos, search, searchStage,
      limits: o.status === 'searching' ? this.auction.limits(o, (await this.settings.get('dispatch'))) : null,
      destination: o.destination, cargo: o.cargo, loaded: o.loaded, driverOnSite: o.driver_on_site,
      discountReason: actor === 'client' || actor === 'admin' ? o.discount_reason : undefined,
      money: await this.moneyForViewer(o, actor), result: o.result, resultNote: o.result_note,
      pointsFee: actor === 'client' || actor === 'admin' ? o.points_fee ?? 0 : undefined,
      pointsCommission: actor === 'performer' || actor === 'admin' ? o.points_commission ?? 0 : undefined,
      points: actor === 'client' && o.status === 'awaiting_confirmation' && this.referral ? await this.referral.clientAvailable(o.client_id, this.money(o).amount, this.money(o).clientFee) : null,
      bill: o.bill ?? null, billingStep: Number((await this.settings.get('pricing')).billingStepMinutes ?? 60),
      site: o.site, workStartedAt: o.work_started_at ?? null, waitRate: performer?.wait_rate ?? null, ownerNote: o.owner_note ?? null, partMode: o.part_mode ?? null, waitStartedAt: o.wait_started_at ?? null, waitMinutes: o.wait_minutes ?? 0,
      consultHint: o.consult_hint, consultOf: o.consult_of,
      preferredPerformerId: o.preferred_performer_id ?? null,
      continuationOf: o.continuation_of ?? null, caseRootId,
      parallelTow: actor === 'client' || actor === 'admin' ? o.parallel_consent ?? null : null,
      caseSummary: {
        rootId: caseRootId, stages: caseSteps, serviceBookings: caseServiceStages,
        ecuReferrals:caseEcuReferrals,
        confirmedTotal: caseConfirmedTotal,
        multiStage: caseSteps.length + caseServiceStages.length + caseEcuReferrals.length > 1,
      },
      canContinueWithTow: actor === 'client' && o.status === 'completed' &&
        o.service !== 'tow' && ['cause_found', 'not_found'].includes(o.result) &&
        !caseRows.some((step: any) => step.continuation_of === o.id && step.status !== 'cancelled'),
      siteFlags: o.site_flags ?? [], lateMinutes: o.late_minutes ?? 0, hintCheck: o.hint_check,
      consultFrom: o.consult_of ? await this.db.one(`select o.number, o.consult_hint as hint, u.name as performer_name from orders o
          left join users u on u.id=o.performer_id where o.id=$1`, [o.consult_of]) : null,
      recommendedCenter: o.recommended_center_id ? await this.db.one(`select id, name, address from service_centers where id=$1`, [o.recommended_center_id]) : null,
      followUps: o.service === 'consult' ? await this.db.query(`select id, number, service, status from orders where consult_of=$1 order by created_at`, [o.id]) : [],
      consultBack,
      consultDiscountAvailable: consultBack && actor === 'client'
        ? await this.consultationDiscount(this.db, o, consultBack) : null,
      cancelReason: o.cancel_reason, cancelStage: o.cancel_stage,
      cancelBreakdown: actor === 'client' || actor === 'admin' ? cancelBreakdown : null,
      cancellationPayment: cancellationPayment ? {
        paymentStatus: cancellationPayment.payment_status,
        paymentTotal: cancellationPayment.payment_total,
        refundedAmount: cancellationPayment.refunded_amount,
        operationStatus: cancellationPayment.operation_status,
        operationAction: cancellationPayment.operation_action,
        amountToCapture: cancellationPayment.amount_to_capture,
        plannedRefund: cancellationPayment.planned_refund,
      } : null,
      createdAt: o.created_at, acceptedAt: o.accepted_at, arrivedAt: o.arrived_at, completedAt: o.completed_at,
      performer: performer ? { ...performer, lat:null, lng:null, location_at:null,
        ...((actor==='client'||actor==='admin') && ['accepted','en_route'].includes(o.status) && o.service!=='consult'
          ? await this.currentOrderGps(o.id,o.performer_id,user.id) : null) } : null,
      client,
      events: actor === 'client' || actor === 'admin'
        ? events : events.map((e: any) => ({ type: e.type, actor_id: e.actor_id, created_at: e.created_at })),
      you: actor ?? 'candidate',
      actions: unilateral && ['pending_client','disputed'].includes(unilateral.status)
        ? (actor==='client' && unilateral.status==='pending_client' ? ['confirm_amount'] : [])
        : actor ? canDo(o.status, actor).filter(action => action !== 'owner_approve' ||
          (user.id === o.client_id && !user.owner_id && user.roles.includes('client') && !user.roles.includes('driver'))) : [],
    };
  }

  async performerOrderPage(user: AuthUser, view: 'active' | 'history', page: number, number: number | null) {
    if (!user.roles.some(role => ['master','tow','service'].includes(role))) throw forbidden('Нет доступа к заявкам исполнителя');
    if (!['active','history'].includes(view) || !Number.isSafeInteger(page) || page < 1 || page > 100000 ||
        (number !== null && (!Number.isSafeInteger(number) || number < 1 || number > 2147483647)))
      throw bad('bad_order_page', 'Некорректные параметры списка заявок');
    const pageSize = 30;
    const rows = await this.list(user, 'performer', undefined, {view, page, number});
    return {items: rows.slice(0,pageSize), page, pageSize, hasNext: rows.length > pageSize};
  }

  async list(user: AuthUser, scope: 'client' | 'performer', status?: string,
    pageOptions?: {view:'active'|'history'; page:number; number:number|null}) {
    // The former creator must not receive the old fleet's address, location or
    // financial archive merely because created_by still references their UUID.
    const clientScope = (alias: string) =>
      `(${alias}.client_id=$1 or (${alias}.created_by=$1 and ${this.liveDriverLink(alias,'$1')}))`;
    const where = scope === 'performer' ? 'o.performer_id = $1' : clientScope('o');
    // Keep every visible current order, including owner approval, independently
    // of the archive budget. Apply the same live driver scope to the archive.
    const allClientActive = scope === 'client' && !status;
    const terminal = "('completed','cancelled','no_performer')";
    const clientHistoryWindow = allClientActive ? `and (o.status not in ${terminal} or o.id in (
      select h.id from orders h where ${clientScope('h')} and h.status in ${terminal}
      order by coalesce(case when h.status='cancelled' then h.cancelled_at when h.status='completed' then h.completed_at end,h.created_at) desc, h.id desc limit 100))` : '';
    // The performer workdesk must not lose an assigned job when newer history
    // fills the archive. Keep the existing 100-row history budget separately
    // from active assigned stages, in the same SQL snapshot and owner scope.
    const activeStages = "('accepted','en_route','arrived','working','awaiting_confirmation')";
    const includeAllActive = scope === 'performer' && !status && !pageOptions;
    // Keep an unresolved settlement visible in Active even after physical work ends.
    const ongoing = `(o.status in ${activeStages} or coalesce(uc.status in ('pending_client','disputed'),false))`;
    const pageFilter = pageOptions ? `and ${pageOptions.view === 'active' ? ongoing : 'not '+ongoing}
      and ($2::integer is null or o.number=$2)` : '';
    const performerHistoryWindow = includeAllActive ? `and (o.status in ${activeStages} or o.id in (
      select h.id from orders h where h.performer_id=$1 and h.status not in ${activeStages}
      order by h.created_at desc, h.id desc limit 100))` : '';
    const listLimit = pageOptions ? 'limit 31 offset $3' : (includeAllActive||allClientActive) ? '' : 'limit 100';
    const items = await this.db.query<any>(
      `select o.id, o.number, o.status, o.service, o.is_sos, o.problem, o.description, o.address, o.lat, o.lng, o.brand, o.estimate, o.work_amount, o.call_out_amount,
              o.client_fee_pct, o.discount_amount, o.payment_method,
              ${scope === 'client' ? `case when o.status='completed' and o.payment_method<>'cash' then exists(select 1 from payments p where p.order_id=o.id and p.kind='work' and p.status='pending') else false end as work_payment_pending,` : ''}
              o.created_at, o.accepted_at, o.en_route_at, o.arrived_at, o.completed_at, ${scope === 'client' ? 'o.cancelled_at,' : ''} o.consult_of,
              o.performer_id, o.commission_pct_override, o.points_commission,
              o.case_root_id, o.continuation_of, o.result, o.result_note, o.vehicle_id,
              uc.status as unilateral_status,
              v.brand as v_brand, v.model as v_model, v.year as v_year, v.plate as v_plate,
              -- These fields are the same public professional card already shown
              -- in the authenticated order detail. Never expose phone or raw GPS.
              perf.name as performer_name, perf.rating::float as performer_rating,
              perf.rating_count as performer_rating_count,
              -- Staged dispatch ETA is an estimate made at dispatch; never
              -- present it as a fresh live GPS arrival time.
              (select d.road_eta_minutes from order_dispatch d
                 where d.order_id=o.id and d.performer_id=o.performer_id
                   and d.road_eta_minutes is not null
                 order by d.sent_at desc nulls last limit 1) as dispatch_eta_minutes,
              (select coalesce(company_name, name) from users where id=o.client_id) as client_name
         from orders o left join vehicles v on v.id=o.vehicle_id
         left join users perf on perf.id=o.performer_id
         left join order_unilateral_closures uc on uc.order_id=o.id where ${where} ${status ? 'and o.status = $2' : ''} ${clientHistoryWindow} ${performerHistoryWindow} ${pageFilter} order by o.created_at desc, o.id desc ${listLimit}`,
      pageOptions ? [user.id,pageOptions.number,(pageOptions.page-1)*30] : status ? [user.id, status] : [user.id],
    );
    // The archive and the order detail must use the same final price formula.
    // Do not recalculate totals from just call_out_amount + work_amount on the client.
    if (scope === 'performer') {
      return Promise.all(items.map(async (row: any) => {
        const { client_fee_pct, discount_amount, commission_pct_override,
          points_commission, ...order } = row;
        void client_fee_pct; void discount_amount; void commission_pct_override; void points_commission;
        return { ...order, money: await this.moneyForViewer(row, 'performer') };
      }));
    }
    return items.map((row: any) => {
      const { commission_pct_override, points_commission, ...order } = row;
      void commission_pct_override; void points_commission;
      return { ...order, money: this.money(row) };
    });
  }

  /**
   * Смена статуса только если заявка всё ещё в том состоянии, которое видел человек.
   * Иначе — конфликт: два одновременных действия не перезапишут друг друга.
   */
  private async guarded(q: Queryable, sql: string, params: unknown[]) {
    const r = await q.query(sql + ' returning id', params);
    if (!r.length) throw conflict('state_changed', 'Заявка уже изменилась — обновите экран');
  }

  /**
   * Поставить исполнителя в звонки/торги заявки — под блокировкой исполнителя, той же, что при выборе.
   * Если он в этот миг взял другую заявку или ушёл с линии — не ставим. false — не поставлен.
   */
  async enlist(performerId: string, sql: string, params: unknown[], requireInserted = false) {
    return this.db.tx(async (q) => {
      const p = await q.one<{ line_status: string; paused: boolean }>(
        'select line_status, paused from performer_profiles where user_id=$1 for update', [performerId]);
      if (!p || p.paused || p.line_status === 'offline' || p.line_status === 'on_job') return false;
      if (await this.busyWith(q, performerId, null) || await this.hasUpcomingReservation(q, performerId)) return false;
      const rows=await q.query(sql, params);
      return !requireInserted || rows.length>0;
    });
  }

  // Занятость исполнителя ----------------------------------------------------

  /** Кому заявку не предлагаем: исполнитель не берёт этого клиента или клиент скрыл исполнителя («Не предлагать») */
  async blockedBy(clientId: string) {
    return (await this.db.query<{ performer_id: string }>(
      `select performer_id from performer_blocks where client_id=$1
       union select performer_id from client_prefs where client_id=$1 and pref='hide'`, [clientId])).map((r) => r.performer_id);
  }

  /** «Мои мастера»: кто уже работал у клиента, с отметками «избранное» / «не предлагать» */
  async myPerformers(user: AuthUser) {
    const clientId = user.owner_id ?? user.id;
    return this.db.query(
      `select u.id, u.name, u.rating::float as rating, u.rating_count, p.kind, p.line_status, p.specialties, cp.pref,
              count(o.id)::int as jobs, max(o.completed_at) as last_at,
              (array_agg(o.service order by o.completed_at desc))[1] as last_service
         from orders o join users u on u.id=o.performer_id join performer_profiles p on p.user_id=u.id
         left join client_prefs cp on cp.client_id=o.client_id and cp.performer_id=u.id
        where o.client_id=$1 and o.status='completed'
        group by u.id, p.kind, p.line_status, p.specialties, cp.pref
       union
       select u.id, u.name, u.rating::float, u.rating_count, p.kind, p.line_status, p.specialties, cp.pref, 0, null, null
         from client_prefs cp join users u on u.id=cp.performer_id join performer_profiles p on p.user_id=u.id
        where cp.client_id=$1 and not exists (select 1 from orders o where o.client_id=$1 and o.performer_id=u.id and o.status='completed')
        order by last_at desc nulls last`, [clientId]);
  }

  async setPref(user: AuthUser, performerId: string, pref: 'fav' | 'hide' | null) {
    const clientId = user.owner_id ?? user.id;
    if (pref) await this.db.query(`insert into client_prefs(client_id, performer_id, pref) values ($1,$2,$3)
      on conflict (client_id, performer_id) do update set pref=excluded.pref, created_at=now()`, [clientId, performerId, pref]);
    else await this.db.query('delete from client_prefs where client_id=$1 and performer_id=$2', [clientId, performerId]);
    return { pref };
  }

  /**
   * Immediate jobs have no trustworthy upper bound on duration yet.
   * Until the scheduled dispatch path exists, do not assign an unbounded
   * job to a performer with any non-expired confirmed reservation.
   * Proposals and cancelled/completed intervals never block. Do not use
   * this as a presence state or as evidence of actual physical work.
   * Future reservation writers MUST take the same profile row lock and
   * check active jobs before confirmation.
   */
  async hasUpcomingReservation(q: Queryable, performerId: string) {
    return !!(await q.one(
      "select 1 from performer_time_reservations where performer_id=$1 and status='confirmed' and ends_at>$2 limit 1",
      [performerId, this.now()]));
  }

  /** Есть ли у исполнителя другая заявка в работе */
  async busyWith(q: Queryable, performerId: string, exceptOrderId: string | null) {
    return !!(await q.one(
      `select 1 from orders o where o.performer_id=$1
       and o.status in ('accepted','en_route','arrived','working','awaiting_confirmation')
       and not (o.status='awaiting_confirmation' and
         (o.service='consult' or exists (
           select 1 from order_unilateral_closures uc
             where uc.order_id=o.id and uc.status in ('pending_client','disputed'))))
       and ($2::uuid is null or o.id<>$2::uuid) limit 1`,
      [performerId, exceptOrderId]));
  }

  /**
   * Исполнитель занят (взял заявку, ушёл с линии, на паузе) — убираем его из всех других торгов и звонков:
   * отклики отзываются, «звонки» гаснут. Возвращает, кого и о чём сообщить.
   */
  async release(q: Queryable, performerId: string, exceptOrderId: string | null) {
    const rows = await q.query<{ order_id: string; client_id: string; created_by: string }>(
      `update order_dispatch d set status='cancelled', responded_at=$3
         from orders o
        where o.id=d.order_id and d.performer_id=$1 and ($2::uuid is null or d.order_id<>$2::uuid)
          and d.status in ('queued','ringing','bidding') and o.status='searching'
        returning d.order_id, o.client_id, o.created_by`,
      [performerId, exceptOrderId, this.now()]);
    const bids = await q.query<{ order_id: string }>(
      `update bids set status='withdrawn', updated_at=now()
        where performer_id=$1 and status='active' and ($2::uuid is null or order_id<>$2::uuid) returning order_id`,
      [performerId, exceptOrderId]);
    const orders = new Map<string, string[]>();
    for (const r of rows) orders.set(r.order_id, [r.client_id, r.created_by]);
    for (const b of bids) if (!orders.has(b.order_id)) {
      const o = await q.one<{ client_id: string; created_by: string }>('select client_id, created_by from orders where id=$1', [b.order_id]);
      if (o) orders.set(b.order_id, [o.client_id, o.created_by]);
    }
    return { performerId, orders: [...orders.entries()].map(([orderId, clients]) => ({ orderId, clients })) };
  }

  /** После release: клиентам — обновить отклики, исполнителю — закрыть вызовы; если там звонили приоритетным — звоним дальше */
  async afterRelease(r: { performerId: string; orders: { orderId: string; clients: string[] }[] }) {
    for (const o of r.orders) {
      this.notifier.live(await this.customerRecipients({
        id: o.orderId, client_id: o.clients[0], created_by: o.clients[1],
      }), { type: 'order', orderId: o.orderId, status: 'searching', offers: true });
      this.notifier.live([r.performerId], { type: 'order', orderId: o.orderId, status: 'released' });
      await this.ringNext(o.orderId);
    }
  }

  // Внутреннее -------------------------------------------------------------

  private async mustBePerformer(user: AuthUser, orderId: string) {
    const o = await this.db.one('select * from orders where id=$1', [orderId]);
    if (!o) throw notFound();
    if (o.performer_id !== user.id) throw forbidden('Это не ваша заявка');
    return o;
  }

  private async mustBeClient(user: AuthUser, orderId: string) {
    const o = await this.mustSee(user, orderId);
    if (this.actorOf(user, o) !== 'client') throw forbidden('Это не ваша заявка');
    return o;
  }

  async event(q: Queryable, orderId: string, actorId: string | null, type: string, data: unknown) {
    await q.query('insert into order_events(order_id, actor_id, type, data) values ($1,$2,$3,$4)', [orderId, actorId, type, data]);
  }

  async systemMessage(orderId: string, body: string) {
    const m = await this.db.one(
      `insert into chat_messages(order_id, sender_id, kind, body) values ($1, null, 'system', $2) returning id, order_id, sender_id, kind, body, created_at`,
      [orderId, body],
    );
    if(!m)return;
    // Retain the event shape used by installed clients, but never send
    // customer-only financial text to a performer or obsolete participant.
    const people=await currentChatPeople(this.db,orderId);
    const performers=new Set(people.filter(p=>p.who==='performer').map(p=>p.id));
    const customers=people.filter(p=>!performers.has(p.id)).map(p=>p.id);
    if(customers.length)this.notifier.live(customers,{type:'chat',message:m});
    if(performers.size)this.notifier.live([...performers],{type:'chat',message:{...m,body:redactChatSystemBody(body)}});

  }
}

export type { Action };

/** «2 ч», «1,5 ч» — сколько шагов насчитано */
export function hoursText(units: number, step: number) {
  const h = (units * step) / 60;
  return `${String(h).replace('.', ',')} ч`;
}
