import { createHash } from 'node:crypto';
import { diagnosticTimeline } from './miniTimeline.ts';
import type { Db } from '../db/index.ts';
import type { SettingsService } from './settings.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';
import { slot, endOfMoscowDay, validSchedule, type Schedule } from '../domain/schedule.ts';
import { normalizePhone } from '../util.ts';
import { plausibleGpsStep, validGpsCaptureTime } from '../domain/geo.ts';
import { assertRoleExtension, validateRoles } from '../domain/roles.ts';

export interface PerformerInput {
  kind: 'master' | 'tow' | 'service' | 'ecu';
  name?: string;
  specialties?: string[];
  brands?: Record<string, 'excellent' | 'good' | 'last_resort' | 'refuse'>;
  tier?: 'eco' | 'comfort' | 'pro';
  callOutPrice?: number | null;
  hourPrice?: number | null;
  kmRate?: number | null;
  prepMinutes?: number;
  acceptsGroup?: boolean;
  taxStatus?: 'self_employed' | 'ip' | null;
  inn?: string | null;
  car?: { brand: string; color?: string; plate: string } | null;
  /** До трёх машин; car — та, на которой исполнитель сегодня (её видит клиент) */
  cars?: { brand: string; color?: string; plate: string }[];
}

export class ProfilesService {
  constructor(private db: Db, private settings: SettingsService, private now: () => Date = () => new Date()) {}

  async me(user: AuthUser) {
    const u = await this.db.one(
      `select id, phone, name, roles, status, owner_id, company_name, company_inn, edo_operator, edo_id,
              rating::float as rating, rating_count, created_at from users where id=$1`, [user.id]);
    const performer = await this.performer(user.id);
    const ownerId = user.owner_id ?? user.id;
    const pr = await this.db.one<{ bonus: number; fee: string | null }>(
      `select (select coalesce(sum(amount),0)::int from bonus_entries where user_id=$1) as bonus,
              (select fee_pct_override from users where id=$1) as fee`, [ownerId]);
    const fees = await this.settings.get('fees');
    return { ...u, performer, bonus: pr?.bonus ?? 0, feePct: pr?.fee != null ? Number(pr.fee) : fees.clientFeePct, personalFee: pr?.fee != null };
  }

  async updateMe(userId: string, p: { name?: string; companyName?: string | null; companyInn?: string | null; edoOperator?: string | null; edoId?: string | null; expectedEdo?: {edoOperator?: string|null; edoId?: string|null} }) {
    if (p.companyInn && !/^\d{10}(\d{2})?$/.test(p.companyInn)) throw bad('bad_inn', 'ИНН — 10 или 12 цифр');
    const expected=p.expectedEdo;
    const operatorChanged=p.edoOperator!==undefined, idChanged=p.edoId!==undefined;
    if(expected&&((operatorChanged&&expected.edoOperator===undefined)||(idChanged&&expected.edoId===undefined)))throw bad('edo_expected','Укажите исходные значения изменяемых полей');
    const saved=await this.db.one(
      `update users set name=coalesce($2,name), company_name=coalesce($3,company_name),
         company_inn=coalesce($4,company_inn),
         edo_operator=case when $7::boolean then $5::text else coalesce($5,edo_operator) end,
         edo_id=case when $8::boolean then $6::text else coalesce($6,edo_id) end
       where id=$1 and (not $7::boolean or edo_operator is not distinct from $9::text)
       and (not $8::boolean or edo_id is not distinct from $10::text) returning id`,
      [userId,p.name??null,p.companyName??null,p.companyInn??null,
       expected?(p.edoOperator?.trim()||null):p.edoOperator??null,
       expected?(p.edoId?.trim()||null):p.edoId??null,
       !!expected&&operatorChanged,!!expected&&idChanged,expected?.edoOperator??null,expected?.edoId??null],
    );
    if(expected&&!saved)throw conflict('edo_changed','Реквизиты ЭДО изменились. Сверьте текущие данные.');
  }

  async performer(userId: string) {
    const p = await this.db.one(
      `select p.*, (select coalesce(-sum(amount),0)::int from ledger_entries l
                     where l.performer_id = p.user_id and l.kind in ('cash_commission','cash_commission_paid')) as cash_debt
         from performer_profiles p where p.user_id=$1`, [userId]);
    return p;
  }

  async upsertPerformer(user: AuthUser, p: PerformerInput, extras?: Record<string, unknown>, expectedTow?:Record<string,unknown>) {
    const corridor = (await this.settings.get('pricing')).corridor;
    const inRange = (v: number | null | undefined, min: number, max: number, label: string) => {
      if (v != null && (v < min || v > max)) throw bad('price_out_of_corridor', `${label}: от ${min / 100} до ${max / 100} ₽`);
    };
    inRange(p.callOutPrice, corridor.callOutMin, corridor.callOutMax, 'Выезд');
    inRange(p.hourPrice, corridor.hourMin, corridor.hourMax, 'Час работы');
    if (p.inn && !/^\d{12}$/.test(p.inn)) throw bad('bad_inn', 'ИНН физлица или ИП — 12 цифр');
    if (p.cars && p.cars.length > 3) throw bad('too_many_cars', 'Не больше трёх машин');
    // An ECU shop is stationary: never require or publish a dispatch vehicle.
    if (p.kind==='ecu' && (p.car || p.cars?.length || p.callOutPrice != null
      || p.hourPrice != null || p.kmRate != null))
      throw bad('ecu_stationary','Для специалиста ЭБУ нужна стационарная точка, а не цена выезда или машина');
    if (p.car && p.cars && !p.cars.some((c) => c.plate === p.car!.plate)) throw bad('bad_car', 'Выберите машину из своего списка');

    if (extras !== undefined) {
      const current = await this.performer(user.id);
      if (!current || current.kind !== p.kind)
        throw bad('bad_profile_kind', 'Настраивать заявки можно только в своём кабинете исполнителя');
      if (current.kind === 'tow' && extras.prepAck === false)
        throw bad('need_ack', 'Отметьте, что отвечаете за время на сборы');
    }
    const role = p.kind === 'ecu' ? 'master' : p.kind;
    const userRoles = (await this.db.one<{ roles: string[] }>('select roles from users where id=$1', [user.id]))?.roles ?? user.roles;
    assertRoleExtension(userRoles, role);
    await this.db.tx(async (q) => {
      await q.query(
        `update users set roles = (select array(select distinct unnest(roles || $2::text[]))), name = coalesce($3, name) where id=$1`,
        [user.id, [role], p.name ?? null],
      );
      if(expectedTow!==undefined){
        if(p.kind!=='tow'||extras===undefined)throw bad('tow_expected','Проверка версии допустима только для настроек эвакуатора');
        const locked=await q.one<any>('select kind,km_rate,prep_minutes,extras from performer_profiles where user_id=$1 for update',[user.id]);
        if(!locked||locked.kind!=='tow')throw conflict('tow_changed','Профиль эвакуатора изменился');
        const profileKeys:Record<string,string>={kmRate:'km_rate',prepMinutes:'prep_minutes'};
        const extraKeys=['weekendPct','nightPct','holidayPct','waitRate','takes','towType','maxMass','prepAck'];
        const changed=[...Object.keys(p).filter(k=>k!=='kind'),...Object.keys(extras)];
        if(changed.some(k=>!Object.prototype.hasOwnProperty.call(expectedTow,k)||(!Object.prototype.hasOwnProperty.call(profileKeys,k)&&!extraKeys.includes(k))))throw bad('tow_expected','Нужны исходные значения изменяемых полей');
        for(const k of changed){const actual=Object.prototype.hasOwnProperty.call(profileKeys,k)?locked[profileKeys[k]]:locked.extras?.[k];if(JSON.stringify(actual??null)!==JSON.stringify(expectedTow[k]??null))throw conflict('tow_changed','Настройки изменились: '+k+'. Сверьте текущие данные.');}
      }
      await q.query(
        `insert into performer_profiles(user_id, kind, specialties, brands, tier, call_out_price, hour_price, km_rate,
            prep_minutes, accepts_group, tax_status, inn, car, cars)
         values ($1,$2,coalesce($3::text[],'{electric}'),coalesce($4::jsonb,'{}'),coalesce($5::text,'eco'),$6::int,$7::int,$8::int,
                 coalesce($9::int,0),coalesce($10::boolean,true),$11::text,$12::text,$13::jsonb,coalesce($14::jsonb,'[]'))
         on conflict (user_id) do update set
           kind=excluded.kind,
           specialties=coalesce($3::text[], performer_profiles.specialties),
           brands=coalesce($4::jsonb, performer_profiles.brands),
           tier=coalesce($5::text, performer_profiles.tier),
           call_out_price=case when excluded.kind='ecu' then null when $15::boolean then $6::int else performer_profiles.call_out_price end,
           hour_price=case when excluded.kind='ecu' then null when $16::boolean then $7::int else performer_profiles.hour_price end,
           km_rate=case when excluded.kind='ecu' then null when $17::boolean then $8::int else performer_profiles.km_rate end,
           prep_minutes=coalesce($9::int, performer_profiles.prep_minutes),
           accepts_group=coalesce($10::boolean, performer_profiles.accepts_group),
           tax_status=coalesce($11::text, performer_profiles.tax_status),
           inn=coalesce($12::text, performer_profiles.inn),
           car=case when excluded.kind='ecu' then null else coalesce($13::jsonb,performer_profiles.car) end,
           cars=case when excluded.kind='ecu' then '[]'::jsonb else coalesce($14::jsonb,performer_profiles.cars) end,
           updated_at=now()`,
        [user.id, p.kind, p.specialties ?? null, p.brands ?? null, p.tier ?? null, p.callOutPrice ?? null, p.hourPrice ?? null,
          p.kmRate ?? null, p.prepMinutes ?? null, p.acceptsGroup ?? null, p.taxStatus ?? null, p.inn ?? null,
          p.car ?? (p.cars?.length ? p.cars[0] : null), p.cars ? JSON.stringify(p.cars) : null,
          // SQL NULL is meaningful (reset to platform tier default); an omitted
          // field must still keep its old value during partial profile saves.
          Object.prototype.hasOwnProperty.call(p, 'callOutPrice'),
          Object.prototype.hasOwnProperty.call(p, 'hourPrice'),
          Object.prototype.hasOwnProperty.call(p, 'kmRate')],
      );
      if (extras !== undefined) {
        await q.query(
          `update performer_profiles set extras = (extras || $2::jsonb) - array(select key from jsonb_each($2::jsonb) where key in ('waitRate','maxMass') and value='null'::jsonb), updated_at=now() where user_id=$1`,
          [user.id, JSON.stringify(extras)],
        );
      }
    });
    return this.performer(user.id);
  }

  /** Все движения денег исполнителя: за что начислили, что списали, выплаты — с номером заявки */
  async ledger(userId: string) {
    return this.db.query(
      `select l.id::int as id, l.kind, l.amount,
              case
                when l.kind='cash_commission' then 'Наличный заказ: общая сумма к перечислению площадке'
                when l.kind='cash_commission_paid' then 'Погашение обязательства перед TrakSOS'
                when l.kind='adjustment' and l.note ilike 'Скидка клиенту%' then 'Корректировка взаиморасчётов с TrakSOS'
                else l.note
              end as note,
              l.created_at, o.id as order_id, o.number as order_number, o.service,
              (select t.id from support_tickets t where t.ledger_entry_id = l.id and t.user_id = $1 order by t.created_at desc limit 1) as ticket_id
         from ledger_entries l left join orders o on o.id = l.order_id
        where l.account = 'performer' and l.performer_id = $1 order by l.id desc limit 300`, [userId]);
  }

  async setLine(userId: string, s: { lineStatus?: 'online' | 'on_call' | 'busy' | 'offline'; busyUntil?: string | null; paused?: boolean }) {
    const p = await this.performer(userId);
    if (!p) throw notFound('Сначала заполните профиль исполнителя');
    // Verification photos are voluntary. The route separately enforces
    // accepted terms; missing profiles and blocked users remain restricted.
    if (s.lineStatus && p.line_status === 'on_job' && s.lineStatus !== 'offline') {
      throw bad('on_job', 'Вы на выезде — статус сменится сам, когда клиент подтвердит сумму');
    }
    if (s.lineStatus === 'busy') {
      const until = s.busyUntil ? new Date(s.busyUntil) : null;
      if (!until || until <= this.now() || until.getTime() - this.now().getTime() > 12 * 3600_000) throw bad('bad_busy', 'Перерыв — от нескольких минут до 12 часов');
    }
    // Вышел на линию вне своего графика — значит, хочет работать: график не мешает до конца дня
    const outside = s.lineStatus === 'online' && slot(p.schedule, this.now()) !== 'work';
    await this.db.query(
      `update performer_profiles set line_status = coalesce($2::text, line_status),
         -- Pausing is independent of the timed break; a partial update must retain its deadline.
         busy_until = case when $2::text is null then busy_until when $2::text = 'busy' then $3::timestamptz else null end,
         off_schedule_until = case when $2::text = 'online' then $5::timestamptz when $2::text = 'offline' then null else off_schedule_until end,
         paused = coalesce($4::boolean, paused), missed_in_row = case when $2::text = 'online' then 0 else missed_in_row end, updated_at = now()
       where user_id=$1`,
      [userId, s.lineStatus ?? null, s.busyUntil ?? null, s.paused ?? null, outside ? endOfMoscowDay(this.now()) : null],
    );
    // Ушёл с линии или на паузу — убираем из звонков и торгов
    if (s.lineStatus === 'offline' || s.lineStatus === 'busy' || s.paused === true) await this.onUnavailable?.(userId);
    return this.performer(userId);
  }

  /** Наценки, предоплата, отпуск, запас в машине; у эвакуатора — что берёт, тип, масса. Хранится как есть, проверяется схемой в app.ts. */
  async setExtras(userId: string, e: Record<string, unknown>) {
    const p = await this.performer(userId);
    if (!p) throw notFound('Сначала заполните профиль исполнителя');
    if (p.kind === 'tow' && e.prepAck === false) throw bad('need_ack', 'Отметьте, что отвечаете за время на сборы');
    await this.db.query(`update performer_profiles set extras = (extras || $2::jsonb) - array(select key from jsonb_each($2::jsonb) where key in ('waitRate','maxMass') and value='null'::jsonb), updated_at=now() where user_id=$1`, [userId, JSON.stringify(e)]);
    return this.performer(userId);
  }

  /** Распорядок: рабочие дни и часы. Включённый график сам снимает с линии, когда рабочее время кончилось. */
  async setSchedule(userId: string, sc: Schedule) {
    const err = validSchedule(sc);
    if (err) throw bad('bad_schedule', err);
    const p = await this.performer(userId);
    if (!p) throw notFound('Сначала заполните профиль исполнителя');
    await this.db.query('update performer_profiles set schedule=$2, off_schedule_until=null, updated_at=now() where user_id=$1 and schedule is distinct from $2::jsonb', [userId, sc]);
    return this.performer(userId);
  }

  /** Подключается из app.ts: снять исполнителя со всех торгов и звонков */
  onUnavailable?: (userId: string) => Promise<void>;

  async setLocation(userId: string, lat: number, lng: number): Promise<boolean> {
    return (await this.setLocationReceipt(userId,lat,lng)) !== null;
  }

  /** Timestamp of the committed accepted sample, not the later broadcast time. */
  async setLocationReceipt(userId: string, lat: number, lng: number, sampledAt?:number): Promise<Date|null> {
    return this.db.tx(async q => {
      // Lock the previous point to prevent simultaneous updates from bypassing
      // the jump filter. Server receive time, not client clock, is authoritative.
      const previous = await q.one<any>(
        `select p.lat,p.lng,p.location_at,p.last_gps_capture_ms,p.kind,p.line_status,p.paused,p.extras,
          u.roles,u.status,u.deleted_at from performer_profiles p join users u on u.id=p.user_id
          where p.user_id=$1 for update of p`, [userId]);
      if (!previous) return null;
      // Timestamp-capable clients use the foreground mobile-worker contract.
      // Legacy callers are still compatible until the old API is retired.
      if(sampledAt!==undefined&&(
        previous.status!=='active'||previous.deleted_at!=null||
        !['master','tow'].includes(previous.kind)||!Array.isArray(previous.roles)||
        !previous.roles.includes(previous.kind)||previous.roles.some((r:string)=>r==='admin'||r==='moderator')||
        !['online','on_job','on_call'].includes(previous.line_status)||previous.paused||previous.extras?.vacation
      ))return null;
      const now = new Date();
      const lastCapture=previous.last_gps_capture_ms==null?null:Number(previous.last_gps_capture_ms);
      if(!validGpsCaptureTime(sampledAt,now,lastCapture))return null;
      const prior = previous.lat == null || previous.lng == null || !previous.location_at
        ? null : { lat: Number(previous.lat), lng: Number(previous.lng), at: previous.location_at };
      if (!plausibleGpsStep(prior, { lat, lng }, now)) return null;
      // A legacy sample may refresh the live point but cannot erase the replay watermark.
      await q.query(`update performer_profiles set lat=$2,lng=$3,location_at=$4,
        last_gps_capture_ms=coalesce($5::bigint,last_gps_capture_ms) where user_id=$1`,
        [userId, lat, lng, now, sampledAt??null]);
      // Persist only while a job is in progress. Keep an order-scoped audit
      // trail, not a general history of the performer's movements.
      // Location updates remain live, but cap persisted audit sampling to one
      // point per order per 10 seconds. The profile row lock above serializes
      // concurrent requests from the same performer and prevents burst inserts.
      await q.query(`insert into performer_route_samples(order_id,performer_id,lat,lng,received_at)
        select o.id,$1,$2,$3,$4 from orders o
        where o.performer_id=$1 and o.status='en_route' and o.service<>'consult'
          and o.accepted_at is not null and o.accepted_at<=$4::timestamptz
          and not exists (
            select 1 from performer_route_samples s
            where s.order_id=o.id and s.performer_id=$1 and s.accepted=true
              and s.received_at > $4::timestamptz - interval '10 seconds'
          )`, [userId, lat, lng, now]);
      return now;
    });
  }

  // Машины -------------------------------------------------------------------

  async vehicles(user: AuthUser) {
    const ownerId = user.owner_id ?? user.id;
    const own = user.owner_id ? 'driver_id = $2' : 'true';
    return this.db.query(`select * from vehicles where owner_id=$1 and ${own} order by created_at`, user.owner_id ? [ownerId, user.id] : [ownerId]);
  }

  async vehicleCreateReceipt(user:AuthUser,requestId:string) {
    if(user.owner_id||!user.roles.includes('client')||user.roles.includes('driver'))
      throw forbidden('Машины добавляет владелец');
    const receipt=await this.db.one<{id:string|null}>(`
      select v.id from vehicle_create_receipts r
      join users u on u.id=r.owner_id and u.owner_id is null and u.status='active' and u.deleted_at is null
          and 'client'=any(u.roles) and not ('driver'=any(u.roles))
      left join vehicles v on v.id=r.vehicle_id and v.owner_id=r.owner_id
      where r.owner_id=$1 and r.request_id=$2
    `,[user.id,requestId]);
    return !receipt?{state:'missing'}:receipt.id?{state:'saved',vehicleId:receipt.id}:{state:'removed'};
  }

  async addVehicle(user: AuthUser, v: { brand: string; model?: string; year?: number; plate?: string; trailerPlate?: string; requestId?: string; vin?: string|null }) {
    if (user.owner_id || !user.roles.includes('client') || user.roles.includes('driver')) throw forbidden('Машины добавляет владелец');
    const values=[v.brand,v.model??null,v.year??null,v.plate?.toUpperCase()??null,v.trailerPlate?.toUpperCase()??null];
    const vin=v.vin?.trim().toUpperCase()||null;
    const insert=(q:Pick<Db,'one'>)=>q.one(
      'insert into vehicles(owner_id, brand, model, year, plate, trailer_plate, vin) values ($1,$2,$3,$4,$5,$6,$7) returning *',
      [user.id,...values,vin]);
    if(!v.requestId)return insert(this.db);
    const requestId=v.requestId;
    // Keep existing no-VIN request receipts byte-compatible across upgrades.
    const hash=createHash('sha256').update(JSON.stringify(vin?[...values,vin]:values)).digest('hex');
    return this.db.tx(async q=>{
      // Serialize create attempts for this owner on the same connection.
      const owner=await q.one('select id from users where id=$1 for update',[user.id]);
      if(!owner)throw notFound('Владелец не найден');
      const receipt=await q.one<{payload_hash:string;vehicle_id:string}>('select payload_hash,vehicle_id from vehicle_create_receipts where owner_id=$1 and request_id=$2',[user.id,requestId]);
      if(receipt){
        if(receipt.payload_hash!==hash)throw conflict('vehicle_request_changed','Попытка относится к другим данным машины');
        const existing=await q.one('select * from vehicles where id=$1 and owner_id=$2',[receipt.vehicle_id,user.id]);
        if(!existing)throw conflict('vehicle_request_removed','Машина этой попытки больше недоступна');
        return existing;
      }
      const vehicle=await insert(q);
      if(!vehicle)throw new Error('Vehicle insert did not return a row');
      await q.query('insert into vehicle_create_receipts(owner_id,request_id,payload_hash,vehicle_id) values ($1,$2,$3,$4)',[user.id,requestId,hash,vehicle.id]);
      return vehicle;
    });
  }

  /** Nonblocking optional vehicle details. Owner-only and scoped to own fleet. */
  async updateVehicleDetails(user: AuthUser, vehicleId: string,
    changes: { vin?: string|null; engine?: string|null; configurationNotes?: string|null }) {
    if (user.owner_id || !user.roles.includes('client') || user.roles.includes('driver'))
      throw forbidden('Характеристики машины меняет только владелец');
    if (!Object.keys(changes).length) throw bad('empty_vehicle_details','Укажите изменённое поле');
    const normal=(v:string|null|undefined)=>v == null?null:v.trim() || null;
    const found=await this.db.one(
      'update vehicles set ' +
      ' vin=case when $3::boolean then $4::text else vin end,' +
      ' engine=case when $5::boolean then $6::text else engine end,' +
      ' configuration_notes=case when $7::boolean then $8::text else configuration_notes end' +
      ' where id=$1 and owner_id=$2 returning *',
      [vehicleId,user.id,
        changes.vin !== undefined,normal(changes.vin),
        changes.engine !== undefined,normal(changes.engine),
        changes.configurationNotes !== undefined,normal(changes.configurationNotes)]);
    if (!found) throw notFound('Машина не найдена в вашем гараже');
    return found;
  }

  /**
   * История машины: всё, что по ней делали, — услуга, кто, итог и комментарий мастера, подсказка по телефону.
   * Владелец видит суммы, водитель — только свои заявки и без сумм.
   */
  async vehicleHistory(user: AuthUser, id: string, page=1) {
    const ownerId = user.owner_id ?? user.id;
    const v = await this.db.one('select * from vehicles where id=$1 and owner_id=$2', [id, ownerId]);
    if (!v || (user.owner_id && v.driver_id !== user.id)) throw notFound('Машина не найдена');
    const params=user.owner_id?[id,ownerId,user.id,(page-1)*100]:[id,ownerId,(page-1)*100];
    const offsetParam=user.owner_id?'$4':'$3';
    const rows = await this.db.query(
      `select o.id, o.number, o.service, o.status, o.is_sos, o.problem, o.description, o.result, o.result_note, o.consult_hint,
              o.created_at, o.completed_at, o.created_by, u.name as performer_name,
              coalesce(o.call_out_amount, 0) + coalesce(o.work_amount, 0) as amount,
              o.call_out_amount, o.work_amount, o.bill, o.client_fee_pct, o.discount_amount, o.discount_reason, o.points_fee
         from orders o left join users u on u.id = o.performer_id
        where o.vehicle_id=$1 and o.client_id=$2 ${user.owner_id ? 'and o.created_by=$3' : ''}
        order by case when o.status in ('completed','cancelled','no_performer') then 1 else 0 end, o.created_at desc,o.id desc limit 101 offset ${offsetParam}`,
      params);
    const moreOrders=rows.length>100;if(moreOrders)rows.pop();
    // Записи в сервис-партнёр — в той же истории, с меткой «Ремонт на рембазе»
    const bookings = await this.db.query(
      `select b.id, b.number, b.status, b.need, b.works, b.created_at, b.closed_at, b.amount, b.discount, c.name as center_name
         from service_bookings b join service_centers c on c.id=b.center_id
        where b.vehicle_id=$1 and b.client_id=$2 and b.status not in ('cancelled','declined') ${user.owner_id ? 'and b.created_by=$3' : ''}
        order by case when b.status='closed' then 1 else 0 end,b.created_at desc,b.id desc limit 101 offset ${offsetParam}`,
      params);
    const moreBookings=bookings.length>100;if(moreBookings)bookings.pop();
    for (const b of bookings) {
      rows.push({
        id: b.id, number: b.number, kind: 'service', service: 'service', status: b.status === 'closed' ? 'completed' : b.status,
        problem: 'Ремонт на рембазе', description: b.works?.length ? b.works.join(', ') : null, performer_name: `Рембаза «${b.center_name}»`,
        created_at: b.created_at, completed_at: b.closed_at, amount: b.amount != null ? b.amount - b.discount : 0,
        lines: b.amount != null ? [
          { label: `Работы${b.works?.length ? `: ${b.works.join(', ')}` : ''}`, amount: b.amount },
          ...(b.discount ? [{ label: 'Скидка по совету мастера', amount: -b.discount }] : []),
        ] : null,
      });
    }
    // Разбивка суммы — разворачивается в истории: выезд, время, ожидание, расходники, сбор, скидки и баллы
    for (const r of rows as any[]) {
      if (r.kind === 'service' || r.lines !== undefined) continue;
      const callOut = Number(r.call_out_amount ?? 0), work = Number(r.work_amount ?? 0);
      if (!callOut && !work) { r.lines = null; continue; }
      const b = r.bill;
      const fee = Math.round(((callOut + work) * Number(r.client_fee_pct ?? 0)) / 100);
      const disc = Number(r.discount_amount ?? 0), pts = Number(r.points_fee ?? 0);
      r.lines = [
        { label: r.service === 'consult' ? 'Консультация' : r.service === 'tow' ? 'Перевозка' : 'Выезд', amount: callOut },
        ...(b ? [
          ...(b.units ? [{ label: `Работа · ${String((b.units * b.step) / 60).replace('.', ',')} ч × ${(b.hour / 100).toLocaleString('ru-RU')} ₽`, amount: b.time }] : []),
          ...(b.wait ? [{ label: `Ожидание запчасти · ${b.waitMinutes} мин`, amount: b.wait }] : []),
          ...(b.extras ?? []).map((x: any) => ({ label: x.name, amount: x.amount })),
        ] : work ? [{ label: 'Работа', amount: work }] : []),
        ...(fee ? [{ label: 'Сервисный сбор', amount: fee }] : []),
        ...(disc - pts > 0 ? [{ label: r.discount_reason && r.discount_reason !== 'Баллы' ? r.discount_reason : 'Скидка', amount: -(disc - pts) }] : []),
        ...(pts ? [{ label: 'Баллами', amount: -pts }] : []),
      ];
      r.amount = callOut + work + fee - disc;
    }
    for (const r of rows as any[]) { delete r.bill; delete r.call_out_amount; delete r.work_amount; delete r.client_fee_pct; delete r.discount_amount; delete r.discount_reason; delete r.points_fee; }
    rows.sort((a: any, b: any) => +new Date(b.created_at) - +new Date(a.created_at));
    const done = rows.filter((r: any) => r.status === 'completed');
    const diagnostics = await diagnosticTimeline(this.db,user,id,'truck');
    return {
      diagnostics,
      page,nextPage:(moreOrders||moreBookings)&&page<1000?page+1:null,
      vehicle: v,
      summary: {
        total: rows.length, completed: done.length, isPage:page>1||moreOrders||moreBookings,
        lastAt: rows[0]?.created_at ?? null,
        spent: user.owner_id ? null : done.reduce((s: number, r: any) => s + Number(r.amount), 0),
      },
      items: rows.map((r: any) => ({ ...r, amount: user.owner_id ? null : Number(r.amount), lines: user.owner_id ? null : r.lines ?? null })),
    };
  }

  async removeVehicle(user: AuthUser, id: string) {
    if (user.owner_id || !user.roles.includes('client') || user.roles.includes('driver'))
      throw forbidden('Машины удаляет только владелец автопарка');
    await this.db.tx(async q => {
      const car = await q.one<{ driver_id: string | null }>(
        'select driver_id from vehicles where id=$1 and owner_id=$2 for update', [id, user.id]);
      if (!car) throw notFound();
      // Insurance and inspection requests retain a required vehicle reference.
      // Preserve even terminal records until an explicit archival policy exists.
      const serviceHistory = await q.one<{ id: string }>(
        'select id from vehicle_service_requests where vehicle_id=$1 limit 1', [id]);
      if (serviceHistory)
        throw conflict('vehicle_service_history_retained', 'Машину нельзя удалить: сохранена история страхования или техосмотра. Обратитесь в поддержку.');
      // Preserve consent and grant evidence until an explicit archival policy exists.
      // The existing vehicle FOR UPDATE lock also serializes the staged writers.
      const history = await q.one<{ retained: boolean }>(`select
        exists(select 1 from fleet_organization_vehicle_scopes where vehicle_id=$1)
        or exists(select 1 from fleet_vehicle_transfer_proposals where vehicle_id=$1) as retained`, [id]);
      if (history?.retained)
        throw conflict('vehicle_history_retained', 'Машину нельзя удалить: сохранена история полномочий или передачи. Обратитесь в поддержку.');
      await q.query('update garage_couplings set ended_at=greatest(now(),started_at) where truck_id=$1 and owner_id=$2 and ended_at is null',[id,user.id]);
      await q.query('delete from vehicles where id=$1 and owner_id=$2', [id, user.id]);
      if (car.driver_id) {
        await q.query(`update users set owner_id=null where id=$1 and owner_id=$2
          and not exists (select 1 from vehicles where driver_id=$1)`, [car.driver_id, user.id]);
      }
    });
  }

  /** Manual assignment uses the same vehicle lock and lifecycle as QR onboarding. */
  async assignDriver(owner: AuthUser, vehicleId: string, rawPhone: string | null) {
    if (owner.owner_id || !owner.roles.includes('client') || owner.roles.includes('driver'))
      throw forbidden('Водителей назначает только владелец автопарка');
    const phone = rawPhone === null ? null : normalizePhone(rawPhone);
    if (rawPhone !== null && !phone) throw bad('bad_phone', 'Неверный номер');
    const driver = await this.db.tx(async q => {
      const vehicle = await q.one<{ id: string; driver_id: string | null }>(
        'select id, driver_id from vehicles where id=$1 and owner_id=$2 for update', [vehicleId, owner.id]);
      if (!vehicle) throw notFound('Машина не найдена');
      let nextDriver: string | null = null;
      if (phone) {
        // Keep the original phone lock for two simultaneous new-account invites.
        await q.query('select pg_advisory_xact_lock(hashtext($1))', [phone]);
        const current = await q.one<{ id: string; owner_id: string | null; roles: string[] }>(
          'select id, owner_id, roles from users where phone=$1 for update', [phone]);
        if (current) {
          if (current.roles.some(r => ['admin','moderator','master','tow','service','insurer',
            'inspection_operator','courier'].includes(r)) ||
            !current.roles.some(r => r === 'client' || r === 'driver'))
            throw forbidden('Назначить водителем можно только клиента или водителя');
          validateRoles(current.roles.filter(r => r !== 'client'), ['driver']);
          const ownCars = await q.one<{ n: number }>(
            'select count(*)::int as n from vehicles where owner_id=$1', [current.id]);
          if ((ownCars?.n ?? 0) > 0)
            throw bad('has_garage', 'Владелец своего транспорта не может стать водителем чужого парка');
          if (current.owner_id && current.owner_id !== owner.id) {
            const assigned = await q.one<{ n: number }>(
              'select count(*)::int as n from vehicles where driver_id=$1', [current.id]);
            if ((assigned?.n ?? 0) > 0)
              throw bad('driver_taken', 'Этот номер уже водитель другого владельца');
          }
          await q.query(`update users set roles=array(select distinct unnest(array_remove(roles, 'client') || '{driver}'::text[])),
            owner_id=$2, registration_kind='driver' where id=$1`, [current.id, owner.id]);
          nextDriver = current.id;
          await q.query('update vehicles set driver_id=null, driver_since=null where driver_id=$1 and id<>$2',
            [current.id, vehicleId]);
        } else {
          const created = await q.one<{ id: string }>(
            "insert into users(phone,roles,owner_id,registration_kind) values ($1,'{driver}',$2,'driver') returning id",
            [phone, owner.id]);
          nextDriver = created!.id;
        }
      }
      await q.query('update vehicles set driver_id=$2, driver_since=case when $2::uuid is null then null else now() end where id=$1',
        [vehicleId, nextDriver]);
      if (vehicle.driver_id && vehicle.driver_id !== nextDriver) {
        await q.query(`update users set owner_id=null where id=$1 and owner_id=$2
          and not exists (select 1 from vehicles where driver_id=$1)`,
          [vehicle.driver_id, owner.id]);
      }
      return nextDriver;
    });
    return { driverId: driver };
  }
}
