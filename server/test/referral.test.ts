import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok, type T } from './helpers.ts';
import { pointsBalance } from '../src/services/referral.ts';

// Реферальные баллы: ссылка, приветственные баллы, 0,5% пригласившему, гашение до 50% сбора/комиссии, сгорание.

let t: T;
let admin: { token: string; id: string };
let inviter: { token: string; id: string };
let master: { token: string; id: string };

async function loginRef(phone: string, ref: string, role?: string) {
  const c = ok(await t.api('POST', '/api/auth/code', { phone }));
  const v = ok(await t.api('POST', '/api/auth/verify', { phone, code: c.devCode, ref, role }));
  t.clock.advance(61);
  return { token: v.token as string, id: v.user.id as string };
}

before(async () => {
  t = await setup();
  admin = await t.login('+79990000001');
  inviter = await t.login('+79991112233');
  master = await t.login('+79992223344', 'master');
  ok(await t.api('PUT', '/api/performer/profile', { kind: 'master', name: 'Иван', specialties: ['electric'], taxStatus: 'self_employed', inn: '780000000001' }, master.token));
  ok(await t.api('POST', `/api/admin/performers/${master.id}/verify`, { decision: 'approved' }, admin.token));
  ok(await t.api('POST', '/api/performer/line', { lineStatus: 'online' }, master.token));
});
after(() => t.close());

test('остаток: траты гасят старые начисления, сгоревшее не считается', () => {
  const d = (s: string) => new Date(s);
  const b = pointsBalance([
    { amount: 1000, expires_at: d('2026-03-01'), created_at: d('2026-01-01') },
    { amount: 500, expires_at: d('2026-12-01'), created_at: d('2026-02-01') },
    { amount: -800, expires_at: null, created_at: d('2026-02-10') },
  ], d('2026-04-01'));
  assert.equal(b.balance, 500, 'потратили 800 из первой тысячи, остаток 200 сгорел 1 марта');
});

test('пригласил клиента: ему подарок, рефереру 10% фактического сбора; баллы не больше 10% заказа', async () => {
  const me = ok(await t.api('GET', '/api/me/referral', undefined, inviter.token));
  assert.match(me.code, /^[A-Z2-9]{6}$/);
  assert.equal(me.balance, 0);

  const friend = await loginRef('+79993334455', me.code);
  const f0 = ok(await t.api('GET', '/api/me/referral', undefined, friend.token));
  assert.equal(f0.balance, 30_000, 'подарок 300 баллов');
  // Повторный вход старым номером по чужой ссылке — ничего не меняет
  const again = await loginRef('+79991112233', f0.code);
  assert.equal(ok(await t.api('GET', '/api/me/referral', undefined, again.token)).balance, 0);

  // Заявка друга: работа час (1 500 ₽) + выезд
  const o = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb', description: 'Свет' }, friend.token)).order;
  ok(await t.api('POST', `/api/orders/${o.id}/offers`, {}, master.token));
  const [f] = ok(await t.api('GET', `/api/orders/${o.id}/offers`, undefined, friend.token)).offers;
  ok(await t.api('POST', `/api/orders/${o.id}/offers/${f.id}/choose`, {}, friend.token));
  ok(await t.api('POST', `/api/orders/${o.id}/step`, { action: 'depart' }, master.token));
  ok(await t.api('POST', `/api/orders/${o.id}/step`, { action: 'arrive' }, master.token));
  const pr = ok(await t.api('POST', `/api/orders/${o.id}/amount`, { result: 'solved' }, master.token));
  // Исполнитель видит только цену услуги и свою комиссию; сбор клиента — в клиентском API.
  assert.equal(pr.money.clientFee, undefined);
  const view = ok(await t.api('GET', `/api/orders/${o.id}`, undefined, friend.token));
  const fee = view.money.clientFee;
  // Клиент видит, сколько баллов можно списать, и вписывает сам
  assert.equal(view.points.max, Math.min(30_000, fee, Math.floor(pr.money.amount * 0.1)));
  const done = ok(await t.api('POST', `/api/orders/${o.id}/confirm`, { total: view.money.total, points: 999_999 }, friend.token));
  const row = (await t.db.one<any>('select points_fee from orders where id=$1', [o.id]))!;
  assert.equal(row.points_fee, Math.min(30_000, fee, Math.floor(pr.money.amount * 0.1)), 'вписал больше — клиентские баллы не превышают 10% заказа и величину сбора');
  assert.equal(done.money.discount, row.points_fee);

  const mine = ok(await t.api('GET', '/api/me/referral', undefined, inviter.token));
  assert.equal(mine.balance, Math.round(Math.max(0, fee - row.points_fee) * 0.1), '10% от фактического сбора платформы после баллов');
  assert.equal(mine.invited.length, 1);
  assert.deepEqual(await t.db.query(`select order_id from ledger_entries where order_id is not null group by order_id having sum(amount) <> 0`), [], 'проводки сходятся');
});

test('мастер гасит баллами до половины комиссии — по наличным уменьшается долг', async () => {
  const creditedAt = t.clock.now();
  await t.db.query(`insert into points_entries(user_id, amount, kind, note, expires_at, created_at)
    values ($1, 100_000, 'admin', 'тест', $2, $3)`,
    [master.id, new Date(creditedAt.getTime()+30*86_400_000), creditedAt]);
  const c = await t.login('+79995550011');
  const o = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb', description: 'Стартер' }, c.token)).order;
  ok(await t.api('POST', `/api/orders/${o.id}/offers`, {}, master.token));
  const [f] = ok(await t.api('GET', `/api/orders/${o.id}/offers`, undefined, c.token)).offers;
  ok(await t.api('POST', `/api/orders/${o.id}/offers/${f.id}/choose`, {}, c.token));
  ok(await t.api('POST', `/api/orders/${o.id}/step`, { action: 'depart' }, master.token));
  ok(await t.api('POST', `/api/orders/${o.id}/step`, { action: 'arrive' }, master.token));
  const pr = ok(await t.api('POST', `/api/orders/${o.id}/amount`, { result: 'solved' }, master.token));
  const before = ok(await t.api('GET', '/api/performer/balance', undefined, master.token)).cash_debt;
  const clientTotal = ok(await t.api('GET', `/api/orders/${o.id}`, undefined, c.token)).money.total;
  ok(await t.api('POST', `/api/orders/${o.id}/confirm`, { total: clientTotal }, c.token));
  const after = ok(await t.api('GET', '/api/performer/balance', undefined, master.token)).cash_debt;
  const commission = Math.round(pr.money.amount * 5 / 100);
  const used = (await t.db.one<any>('select points_commission from orders where id=$1', [o.id]))!.points_commission;
  assert.equal(used, Math.floor(commission / 2));
  assert.equal(after - before, commission + Math.round(pr.money.amount * 5 / 100) - used, 'наличные: долг включает собственную комиссию и собранную клиентскую надбавку');
  assert.deepEqual(await t.db.query(`select order_id from ledger_entries where order_id is not null group by order_id having sum(amount) <> 0`), [], 'проводки сходятся');
});

test('баллы — по желанию: мастер выключил гашение комиссии — баллы целы', async () => {
  ok(await t.api('PUT', '/api/performer/extras', { pointsAuto: false }, master.token));
  const b0 = ok(await t.api('GET', '/api/me/referral', undefined, master.token)).balance;
  const c = await t.login('+79995550022');
  const o = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb', description: 'Фары' }, c.token)).order;
  ok(await t.api('POST', `/api/orders/${o.id}/offers`, {}, master.token));
  const [f] = ok(await t.api('GET', `/api/orders/${o.id}/offers`, undefined, c.token)).offers;
  ok(await t.api('POST', `/api/orders/${o.id}/offers/${f.id}/choose`, {}, c.token));
  ok(await t.api('POST', `/api/orders/${o.id}/step`, { action: 'depart' }, master.token));
  ok(await t.api('POST', `/api/orders/${o.id}/step`, { action: 'arrive' }, master.token));
  const pr = ok(await t.api('POST', `/api/orders/${o.id}/amount`, { result: 'solved' }, master.token));
  const totalClient = ok(await t.api('GET', `/api/orders/${o.id}`, undefined, c.token)).money.total;
  ok(await t.api('POST', `/api/orders/${o.id}/confirm`, { total: totalClient }, c.token));
  assert.equal(ok(await t.api('GET', '/api/me/referral', undefined, master.token)).balance, b0);
  ok(await t.api('PUT', '/api/performer/extras', { pointsAuto: true }, master.token));
});


test('приглашённые: полный счётчик, страницы, реальные роли и изоляция владельца', async () => {
  const account = await t.login('+79995557777');
  await t.db.query(`
    insert into users(phone,name,roles,referred_by,referred_at)
    select '+7999556'||lpad(n::text,4,'0'), 'Page fixture '||n,
      case n when 1 then array['insurer'] when 2 then array['inspection_operator']
        when 3 then array['courier'] when 4 then array['master','service']
        when 5 then array['driver'] else array['client'] end,
      $1, '2026-11-25T00:00:00Z'::timestamptz
    from generate_series(1,103) n
  `,[account.id]);
  const first=ok(await t.api('GET','/api/me/referral',undefined,account.token));
  const second=ok(await t.api('GET','/api/me/referral?invitedPage=1',undefined,account.token));
  const empty=ok(await t.api('GET','/api/me/referral?invitedPage=2',undefined,account.token));
  assert.equal(first.invitedTotal,103);
  assert.equal(second.invitedTotal,103);
  assert.equal(empty.invitedTotal,103);
  assert.equal(first.invitedPage,0);
  assert.equal(second.invitedPage,1);
  assert.equal(first.invitedPageSize,100);
  assert.equal(first.invited.length,100);
  assert.equal(second.invited.length,3);
  assert.deepEqual(empty.invited,[]);
  const names=[...first.invited,...second.invited];
  assert.equal(new Set(names.map((x:any)=>x.name)).size,103);
  for(const [n,role] of [[1,'insurer'],[2,'inspection'],[3,'courier'],[4,'master_service'],[5,'driver']])
    assert.equal(names.find((x:any)=>x.name==='Page fixture '+n)?.who,role);
  const again=ok(await t.api('GET','/api/me/referral',undefined,account.token));
  assert.deepEqual(again.invited,first.invited);
  const foreign=ok(await t.api('GET','/api/me/referral',undefined,inviter.token));
  assert.equal(foreign.invited.some((x:any)=>x.name.startsWith('Page fixture ')),false);
  for(const value of ['-1','1.5','abc','100001'])
    assert.equal((await t.api('GET','/api/me/referral?invitedPage='+value,undefined,account.token)).status,400);
  assert.equal((await t.api('GET','/api/me/referral?invitedPage=1')).status,401);
  assert.equal(first.balance,0);
  assert.equal(second.balance,0);
});
