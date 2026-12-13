// Реферальные баллы. 1 балл = 1 ₽ скидки на сбор клиента или комиссию исполнителя/рембазы.
// Баллы не выводятся деньгами — это скидка на услуги площадки. Гасят не больше spendCapPct
// сбора/комиссии с одной заявки, живут ttlDays (начисленные в бесплатный месяц — от его конца).
//
// За что начисляются (суммы — в настройках «referral»):
//  · пригласил клиента — clientSharePct от сервисного сбора, учитывая скидку баллами, days дней;
//  · приглашённому клиенту — welcome на первую заявку;
//  · мастер пригласил мастера — performerReward, когда новичок выполнит performerJobs заявок;
//  · пригласил рембазу — serviceReward после её первого закрытого счёта.
// Приветственный подарок клиенту начисляется при регистрации по действительной ссылке.
// Вознаграждение пригласившему клиента — после расчёта по оплаченной заявке.

import { randomBytes } from 'node:crypto';
import type { Db, Queryable } from '../db/index.ts';
import type { SettingsService } from './settings.ts';
import type { Notifier } from './notify.ts';
import type { AuthUser } from '../http/router.ts';
import { pct, cappedPct, commissionPct } from '../domain/money.ts';
import { rub } from '../util.ts';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DAY = 86_400_000;

type Entry = { id?: number; amount: number; expires_at: Date | null; created_at: Date };

/** Остаток с учётом сгорания: траты гасят самые старые начисления (FIFO) */
export function pointsBalance(entries: Entry[], at: Date) {
  const lots: { left: number; exp: number }[] = [];
  const now = at.getTime();
  // Equal timestamps are common in a single invoice transaction and in test
  // clocks. Use the monotonically increasing ledger id as the FIFO tie-breaker;
  // database row order without ORDER BY must never change an account balance.
  for (const e of [...entries].sort((a, b) =>
    new Date(a.created_at).getTime() - new Date(b.created_at).getTime() ||
    (a.id ?? 0) - (b.id ?? 0))) {
    const t = new Date(e.created_at).getTime();
    // A future-dated ledger event is not yet part of this balance snapshot.
    if (t > now) continue;
    if (e.amount > 0) { lots.push({ left: e.amount, exp: e.expires_at ? new Date(e.expires_at).getTime() : Infinity }); continue; }
    let need = -e.amount;
    for (const l of lots) {
      if (need <= 0) break;
      if (l.exp <= t || l.left <= 0) continue;
      const take = Math.min(l.left, need);
      l.left -= take; need -= take;
    }
  }
  const live = lots.filter((l) => l.exp > now && l.left > 0);
  const soon = live.filter((l) => l.exp - now < 30 * DAY).reduce((s, l) => s + l.left, 0);
  return { balance: live.reduce((s, l) => s + l.left, 0), expiringSoon: soon };
}

export class ReferralService {
  /** Проводки по счёту исполнителя — из платёжного сервиса */
  ledger: ((q: Queryable, orderId: string | null, paymentId: string | null, e: { account: string; performerId?: string; amount: number; kind: string; note?: string }[]) => Promise<void>) | null = null;

  constructor(private db: Db, private settings: SettingsService, private notifier: Notifier, private now: () => Date = () => new Date()) {}

  async code(userId: string) {
    const u = await this.db.one<{ ref_code: string | null }>('select ref_code from users where id=$1', [userId]);
    if (u?.ref_code) return u.ref_code;
    for (let i = 0; i < 5; i++) {
      const c = [...randomBytes(6)].map((b) => ALPHABET[b % ALPHABET.length]).join('');
      try {
        const r = await this.db.one<{ ref_code: string }>(
          `update users set ref_code=$2 where id=$1 and ref_code is null and not exists (select 1 from users where ref_code=$2) returning ref_code`, [userId, c]);
        if (r) return r.ref_code;
      } catch (error) {
        // NOT EXISTS cannot prevent a concurrent unique-index collision.
        // Retry only a unique violation with evidence of this code collision;
        // never hide unrelated database failures.
        if ((error as { code?: string } | null)?.code !== '23505') throw error;
        const collision = await this.db.one('select id from users where ref_code=$1', [c]);
        if (!collision) throw error;
      }
      const again = await this.db.one<{ ref_code: string | null }>('select ref_code from users where id=$1', [userId]);
      if (again?.ref_code) return again.ref_code;
    }
    throw new Error('Не удалось выдать код');
  }

  private async expiresAt(q: Queryable) {
    // When granting points during settlement, do not request another
    // connection while this transaction is already holding one.
    const {referral:r,fees}=await this.settings.all(q===this.db?undefined:q);
    const freeEnd = fees.freeUntil ? new Date(fees.freeUntil + 'T23:59:59+03:00').getTime() : 0;
    return new Date(Math.max(this.now().getTime(), freeEnd) + r.ttlDays * DAY);
  }

  async balance(userId: string, q: Queryable = this.db) {
    const rows = await q.query<Entry>(
      'select id, amount, expires_at, created_at from points_entries where user_id=$1 order by created_at, id',
      [userId]);
    return pointsBalance(rows, this.now());
  }

  async grant(q: Queryable, p: { userId: string; amount: number; kind: string; orderId?: string | null; bookingId?: string | null; refUserId?: string | null; note: string }) {
    if (p.amount <= 0) return 0;
    // The database uniquely identifies each referral event. A retry is not a
    // second earning; do not issue either more points or another notification.
    const inserted = await q.one<{ amount: number }>(
      `insert into points_entries(user_id, amount, kind, order_id, booking_id, ref_user_id, note, expires_at, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict do nothing returning amount`,
      [p.userId, p.amount, p.kind, p.orderId ?? null, p.bookingId ?? null, p.refUserId ?? null, p.note, await this.expiresAt(q), this.now()]);
    if (!inserted) return 0;
    const title = `+${rub(p.amount).replace(' ₽', '')} баллов`;
    if (q !== this.db) {
      // Do not open Notifier's separate DB transaction while holding locks in
      // a settlement transaction: it could expose an uncommitted reward or
      // deadlock on the same user's FK. Commit inbox + points atomically.
      await q.query(
        `insert into notifications(user_id,kind,title,body,data) values ($1,'points',$2,$3,$4)`,
        [p.userId, title, p.note, {}]);
    } else {
      // Standalone grants are already durable. Optional push/inbox delivery
      // failures may not turn them into retryable financial operations.
      try {
        await this.notifier.notify([p.userId], { type: 'points' },
          { kind: 'normal', title, body: p.note, data: {} });
      } catch (error) {
        console.warn('[referral-notify]', error instanceof Error ? error.message : String(error));
      }
    }
    return p.amount;
  }

  /** Погасить баллами не больше cap% от суммы. Возвращает, сколько списали */
  /** Сколько можно погасить баллами с этой суммы: min(остаток, cap% от суммы) */
  async available(userId: string, base: number, q: Queryable = this.db) {
    const r = await this.settings.get('referral',q===this.db?undefined:q);
    const cap = Math.max(0, Math.floor((base * r.spendCapPct) / 100));
    const { balance } = await this.balance(userId, q);
    return { balance, cap, max: Math.min(balance, cap) };
  }

  async spend(q: Queryable, userId: string, base: number, note: string, orderId?: string | null, bookingId?: string | null, want?: number | null) {
    // The caller supplies the settlement transaction. Serialize all point
    // spends for this user across unrelated orders / workshop invoices before
    // reading FIFO balance (an order-row lock alone is insufficient).
    await q.one('select id from users where id=$1 for update', [userId]);
    const a = await this.available(userId, base, q);
    const use = Math.max(0, Math.min(a.max, want ?? a.max));
    if (use <= 0) return 0;
    const row = await q.one<{ amount: number }>(
      `insert into points_entries(user_id, amount, kind, order_id, booking_id, note, created_at)
       values ($1,$2,'spend',$3,$4,$5,$6) on conflict do nothing returning amount`,
      [userId, -use, orderId ?? null, bookingId ?? null, note, this.now()]);
    return row ? use : 0;
  }

  /** Вход по ссылке: только новый номер, не сам себя. Новому клиенту — приветственные баллы */
  async attach(user: AuthUser & { inserted?: boolean }, code: string) {
    if (!user.inserted) return false;
    const cleaned = code.trim().toUpperCase();
    // The referral link and first welcome credit are one transaction. A DB
    // failure cannot leave a permanently attached newcomer with no gift.
    return this.db.tx(async (q) => {
      const ref = await q.one<{ id: string }>('select id from users where ref_code=$1', [cleaned]);
      if (!ref || ref.id === user.id) return false;
      const ok = await q.one(
        'update users set referred_by=$2, referred_at=$3 where id=$1 and referred_by is null returning id',
        [user.id, ref.id, this.now()]);
      if (!ok) return false;
      const r = await this.settings.get('referral',q);
      if (user.roles.includes('client')) await this.grant(q, {
        userId: user.id, amount: r.welcome, kind: 'welcome',
        refUserId: ref.id, note: 'Подарок за вход по приглашению — гасит сервисный сбор',
      });
      return true;
    });
  }

  /** К клиентскому заказу: ограничение не выше 10% стоимости заказа и не выше самого сбора. */
  async clientAvailable(userId: string, orderAmount: number, clientFee: number, q: Queryable = this.db) {
    const r = await this.settings.get('referral',q===this.db?undefined:q);
    const { balance } = await this.balance(userId, q);
    const cap = Math.max(0, Math.min(clientFee, pct(orderAmount, r.clientSpendCapPct)));
    return { balance, cap, max: Math.min(balance, cap) };
  }

  /** Заявка подтверждена: баллы гасят только сбор клиента в пределах лимита заказа. */
  async spendClientFee(q: Queryable, order: any, clientFee: number, want: number) {
    if (want <= 0) return 0;
    const amount = Number(order.call_out_amount ?? order.estimate?.callOut ?? 0) + Number(order.work_amount ?? 0);
    await q.one('select id from users where id=$1 for update', [order.client_id]);
    const a = await this.clientAvailable(order.client_id, amount, clientFee, q);
    const used = Math.max(0, Math.min(a.max, want));
    if (used <= 0) return 0;
    const spent = await q.one<{ amount: number }>(
      `insert into points_entries(user_id,amount,kind,order_id,note,created_at)
       values ($1,$2,'spend',$3,$4,$5) on conflict do nothing returning amount`,
      [order.client_id,-used,order.id,`Сервисный сбор по заявке №${order.number}`,this.now()]);
    if (!spent) return 0; // A replay must not add the discount a second time.
    await q.query(`update orders set points_fee=$2, discount_amount = discount_amount + $2,
        discount_reason = coalesce(discount_reason, 'Баллы') where id=$1`, [order.id, used]);
    return used;
  }

  /** После расчётов по заявке: исполнитель гасит баллами комиссию, пригласившим — их доля */
  async afterOrder(q: Queryable, order: any, amount: number) {
    const {referral:r,fees}=await this.settings.all(q);
    const perf = order.performer_id ? await q.one<{ is_priority: boolean }>('select is_priority from performer_profiles where user_id=$1', [order.performer_id]) : null;
    // A campaign's rate is frozen in the order at creation. Settlement must
    // never spend worker points against the ordinary 5% fee when this
    // particular order had a 0% or discounted campaign.
    const commission = cappedPct(amount, commissionPct(fees, {
      isPriority: !!perf?.is_priority,
      overridePct: order.commission_pct_override == null ? null : Number(order.commission_pct_override),
      // The same free-fee entitlement must govern points settlement.
      at: order.created_at ? new Date(order.created_at) : this.now(),
    }));
    // 1. Комиссия исполнителя баллами — возвращаем ему на счёт (наличные — уменьшаем долг)
    // Исполнитель сам решает в «Финансах»: гасить ли комиссию баллами и сколько максимум с заявки
    const pref = order.performer_id ? await q.one<{ extras: any }>('select extras from performer_profiles where user_id=$1', [order.performer_id]) : null;
    const auto = pref?.extras?.pointsAuto !== false;
    if (auto && commission > 0 && order.performer_id && this.ledger) {
      const used = await this.spend(q, order.performer_id, commission, `Комиссия по заявке №${order.number}`, order.id, null, pref?.extras?.pointsMax ?? null);
      if (used > 0) {
        await this.ledger(q, order.id, null, [
          { account: 'performer', performerId: order.performer_id, amount: used, kind: order.payment_method === 'cash' ? 'cash_commission_paid' : 'points', note: `Комиссия оплачена баллами: ${rub(used)}` },
          { account: 'platform', amount: -used, kind: order.payment_method === 'cash' ? 'cash_commission_paid' : 'points' },
        ]);
        await q.query('update orders set points_commission=$2 where id=$1', [order.id, used]);
      }
    }
    // 2. Пригласивший клиента — доля от оплаченной заявки, пока не прошло days дней
    const c = await q.one<{ referred_by: string | null; referred_at: Date | null; name: string | null }>('select referred_by, referred_at, name from users where id=$1', [order.client_id]);
    const referralAge = c?.referred_at ? this.now().getTime() - new Date(c.referred_at).getTime() : -1;
    if (c?.referred_by && referralAge >= 0 && referralAge <= r.days * DAY) {
      const clientFee = cappedPct(amount, Number(order.client_fee_pct ?? fees.clientFeePct));
      const actualPoints = await q.one<{points_fee:number|null}>('select points_fee from orders where id=$1',[order.id]);
      const actualFee = Math.max(0, clientFee - Number(actualPoints?.points_fee ?? 0));
      const reward = pct(actualFee, r.clientSharePct);
      if (reward > 0) await this.grant(q, { userId: c.referred_by, amount: reward, kind: 'ref_client', orderId: order.id, refUserId: order.client_id,
        note: `${r.clientSharePct}% от сервисного сбора TrakSOS по заявке №${order.number} приглашённого клиента` });
    }
    // 3. Мастер пригласил мастера — разово, когда новичок выполнит performerJobs заявок
    if (order.performer_id) {
      const p = await q.one<{ referred_by: string | null; n: number }>(
        `select u.referred_by, (select count(*)::int from orders o where o.performer_id=u.id and o.status='completed') as n from users u where u.id=$1`, [order.performer_id]);
      if (p?.referred_by && p.n >= r.performerJobs) {
        // Unique ref_user_id for this kind protects concurrent milestones.
        await this.grant(q, { userId: p.referred_by, amount: r.performerReward,
          kind: 'ref_performer', refUserId: order.performer_id,
          note: `Приглашённый исполнитель выполнил ${r.performerJobs} заявок` });
      }
    }
  }

  /** Рембаза: гасит баллами комиссию счёта; пригласившему — разово после первого закрытого счёта */
  async spendServiceCommission(q: Queryable, ownerId: string, commission: number, bookingId: string, number: number, want: number) {
    if (want <= 0) return 0;
    return this.spend(q, ownerId, commission, `Комиссия по счёту №${number}`, null, bookingId, want);
  }

  async afterBookingClosed(ownerId: string, bookingId: string) {
    const r = await this.settings.get('referral');
    await this.db.tx(async (q) => {
      // The callback can be retried by a payment notification. Never trust a
      // stale booking snapshot or pay an award for another owner's booking.
      const valid = await q.one<{ id: string }>(
        `select b.id from service_bookings b
         join service_centers c on c.id=b.center_id
         where b.id=$1 and c.owner_id=$2 and b.status='closed'
           and (not coalesce(b.payment_required,false)
             or coalesce(b.received_amount,0)-coalesce(b.refunded_amount,0)
               >= coalesce(b.amount,0)+coalesce(b.client_fee,0)-coalesce(b.discount,0))`,
        [bookingId, ownerId]);
      if (!valid) return;
      await q.one('select id from users where id=$1 for update', [ownerId]);
      const o = await q.one<{ referred_by: string | null }>(
        'select referred_by from users where id=$1', [ownerId]);
      if (!o?.referred_by) return;
      // The unique (kind, ref_user_id) ledger constraint admits one reward
      // across multiple closed invoices, concurrent callbacks, and retries.
      await this.grant(q, { userId: o.referred_by, amount: r.serviceReward,
        kind: 'ref_service', bookingId, refUserId: ownerId,
        note: 'Приглашённая рембаза закрыла первый счёт' });
    });
  }

  /** Экран «Пригласить»: код, остаток, история, кого пригласили, правила */
  async mine(user: AuthUser, invitedPage = 0) {
    const code = await this.code(user.id);
    const b = await this.balance(user.id);
    const entries = await this.db.query(
      `select id::int as id, amount, kind, note, expires_at, created_at from points_entries where user_id=$1 order by created_at desc limit 50`, [user.id]);
    const pageSize = 100;
    const page = await this.db.one<{total:number; invited:any[]}>(
      `with page as (
         select u.id, coalesce(nullif(u.company_name,''), nullif(u.name,''), 'Без имени') as name,
           u.referred_at as at,
           case when 'master'=any(u.roles) and 'service'=any(u.roles) then 'master_service'
                when u.roles && '{master,tow}'::text[] then 'performer'
                when 'service'=any(u.roles) then 'service'
                when 'insurer'=any(u.roles) then 'insurer'
                when 'inspection_operator'=any(u.roles) then 'inspection'
                when 'courier'=any(u.roles) then 'courier'
                when 'driver'=any(u.roles) then 'driver'
                when 'client'=any(u.roles) then 'client'
                when 'admin'=any(u.roles) then 'admin'
                when 'moderator'=any(u.roles) then 'moderator'
                else 'other' end as who,
           coalesce((select sum(p.amount) from points_entries p where p.user_id=$1 and p.ref_user_id=u.id and p.amount > 0), 0)::int as earned
         from users u where u.referred_by=$1
         order by u.referred_at desc nulls last, u.id desc limit $2 offset $3
       )
       select (select count(*)::int from users where referred_by=$1) as total,
         coalesce((select jsonb_agg(jsonb_build_object('name',name,'at',at,'who',who,'earned',earned)
           order by at desc nulls last,id desc) from page),'[]'::jsonb) as invited`,
      [user.id,pageSize,invitedPage*pageSize]);
    const invitedTotal=page?.total??0;
    return { code, ...b, entries, invited:page?.invited??[], invitedTotal, invitedPage,
      invitedPageSize:pageSize, rules: await this.settings.get('referral') };
  }
}
