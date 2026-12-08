import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok, type T } from './helpers.ts';

let t: T;
let admin: any, client: any, stranger: any;

before(async () => {
  t = await setup();
  admin = await t.login('+79990000001');
  client = await t.login('+79997770001');
  stranger = await t.login('+79997770002');
});
after(() => t.close());

test('поддержка: обращение по заявке и без, ответы, закрытие; чужое не видно; уведомления', async () => {
  const o = ok(await t.api('POST', '/api/orders', { service: 'electric', zoneId: 'spb' }, client.token)).order;
  const th = ok(await t.api('POST', '/api/support', { topic: 'Мастер не приехал', text: 'Жду уже час, позвоните 8 921 000-00-00', orderId: o.id }, client.token));
  assert.equal(th.order.id, o.id);
  assert.ok(!th.messages[0].body.includes('000-00-00'), 'номер в обращении скрыт');
  // В чат заявки пришло системное сообщение
  const chat = ok(await t.api('GET', `/api/orders/${o.id}/messages`, undefined, client.token));
  assert.ok(chat.messages.some((m: any) => m.body.includes('Подключили поддержку')));
  // Повторное «позвать» по той же заявке — в то же обращение
  const again = ok(await t.api('POST', '/api/support', { topic: 'Мастер не приехал', text: 'Ещё жду', orderId: o.id }, client.token));
  assert.equal(again.id, th.id);
  assert.equal(again.messages.length, 2);

  // Сотрудник видит в очереди, отвечает — клиенту уведомление
  const q = ok(await t.api('GET', '/api/admin/support', undefined, admin.token));
  assert.equal(q[0].id, th.id);
  assert.equal(q[0].waiting, true, 'последнее слово за клиентом — выше в очереди');
  ok(await t.api('POST', `/api/support/${th.id}/messages`, { body: 'Ищем вам другого мастера' }, admin.token));
  const seen = ok(await t.api('GET', `/api/support/${th.id}`, undefined, client.token));
  assert.equal(seen.messages.at(-1).from_staff, true);
  const notes = ok(await t.api('GET', '/api/me/notifications', undefined, client.token));
  assert.ok(notes.unread >= 1);
  assert.ok(notes.items.some((n: any) => n.kind === 'support'));
  ok(await t.api('POST', '/api/me/notifications/read', {}, client.token));
  assert.equal(ok(await t.api('GET', '/api/me/notifications', undefined, client.token)).unread, 0);

  // Чужому не видно, чужую заявку не «позвать»
  assert.equal((await t.api('GET', `/api/support/${th.id}`, undefined, stranger.token)).status, 403);
  assert.equal((await t.api('POST', '/api/support', { topic: 'Другое', text: 'тест', orderId: o.id }, stranger.token)).status, 403);

  // Закрыли — писать нельзя, понятная ошибка
  ok(await t.api('POST', `/api/support/${th.id}/close`, {}, admin.token));
  assert.equal((await t.api('POST', `/api/support/${th.id}/messages`, { body: 'а ещё' }, client.token)).body.error, 'closed');
  // Без заявки
  const gen = ok(await t.api('POST', '/api/support', { topic: 'Не работает приложение', text: 'Не приходит код' }, stranger.token));
  assert.equal(gen.order, null);
  assert.equal(ok(await t.api('GET', '/api/support', undefined, stranger.token)).length, 1);
});

test('статистика: считает заявки, доли и деньги без ошибок на пустых и непустых данных', async () => {
  const s = ok(await t.api('GET', '/api/admin/stats?days=30', undefined, admin.token));
  assert.ok(s.totals.created >= 1);
  assert.equal(typeof s.people.support_open, 'number');
  assert.ok(Array.isArray(s.byDay) && s.byDay.length >= 1);
  assert.equal((await t.api('GET', '/api/admin/stats', undefined, client.token)).status, 403);
});

test('поддержка: курьер может выбрать проблему с доставкой, тема видна в очереди', async () => {
  const courier = await t.login('+79997770003');
  await t.db.query("update users set roles=array['courier']::text[] where id=$1", [courier.id]);
  const topic = 'Проблема с доставкой';
  const topics = ok(await t.api('GET', '/api/support/topics', undefined, courier.token));
  assert.ok(topics.includes(topic));
  const thread = ok(await t.api('POST', '/api/support', { topic, text: 'Получатель не отвечает' }, courier.token));
  assert.equal(thread.topic, topic);
  assert.equal(thread.order, null, 'доставка не является ремонтной заявкой');
  const mine = ok(await t.api('GET', '/api/support', undefined, courier.token));
  assert.ok(mine.some((item: any) => item.id === thread.id && item.topic === topic));
  const queue = ok(await t.api('GET', '/api/admin/support', undefined, admin.token));
  assert.ok(queue.some((item: any) => item.id === thread.id && item.topic === topic));
  assert.equal((await t.api('GET', `/api/support/${thread.id}`, undefined, stranger.token)).status, 403);
});

test('поддержка доставки: отдельная ссылка, права текущего курьера и минимум данных', async () => {
  const courier = await t.login('+79997770004');
  const otherCourier = await t.login('+79997770005');
  await t.db.query("update users set roles=array['courier']::text[] where id=any($1::uuid[])", [[courier.id, otherCourier.id]]);
  const product = ok(await t.api('POST', '/api/admin/shop/products', {name:'Тестовая деталь поддержки',price:1000,stock:3}, admin.token));
  ok(await t.api('PUT', '/api/admin/settings/shop', {enabled:true,delivery:true}, admin.token));
  const order = ok(await t.api('POST', '/api/shop/orders', {items:[{productId:product.id,qty:1}],delivery:'delivery',address:'Тестовый адрес доставки, дом 1'}, client.token));
  for (const status of ['confirmed','ready'])
    ok(await t.api('POST', `/api/admin/shop/orders/${order.id}/status`, {status}, admin.token));
  const assignmentRoute = `/api/admin/shop/orders/${order.id}/courier`;
  const delivery = ok(await t.api('POST', assignmentRoute, {courierId:courier.id}, admin.token));
  const job = ok(await t.api('GET', `/api/courier/jobs/${delivery.id}`, undefined, courier.token));
  const payload = {topic:'Проблема с доставкой',text:'Получатель не отвечает',deliveryId:delivery.id};
  assert.equal((await t.api('POST','/api/support',payload,otherCourier.token)).status,404);
  assert.equal((await t.api('POST','/api/support',payload,client.token)).status,404);
  assert.equal((await t.api('POST','/api/support',{...payload,orderId:order.id},courier.token)).status,400);
  const thread = ok(await t.api('POST','/api/support',payload,courier.token));
  assert.equal(thread.order,null);
  assert.deepEqual(thread.delivery,{id:delivery.id,number:job.orderNumber});
  const mine = ok(await t.api('GET','/api/support',undefined,courier.token));
  assert.equal(mine.find((row:any)=>row.id===thread.id).delivery_number,job.orderNumber);
  const staff = ok(await t.api('GET','/api/admin/support',undefined,admin.token));
  assert.equal(staff.find((row:any)=>row.id===thread.id).delivery_number,job.orderNumber);
  const staffThread = ok(await t.api('GET',`/api/support/${thread.id}`,undefined,admin.token));
  assert.deepEqual(staffThread.delivery,thread.delivery);
  assert.equal((await t.api('GET',`/api/support/${thread.id}`,undefined,otherCourier.token)).status,403);
  ok(await t.api('POST',assignmentRoute,{courierId:otherCourier.id},admin.token));
  assert.equal((await t.api('POST','/api/support',payload,courier.token)).status,404);
  assert.deepEqual(ok(await t.api('GET',`/api/support/${thread.id}`,undefined,courier.token)).delivery,thread.delivery);
  const newThread = ok(await t.api('POST','/api/support',payload,otherCourier.token));
  assert.notEqual(newThread.id,thread.id);
  await t.db.query("update users set roles=array['client']::text[] where id=$1",[otherCourier.id]);
  assert.equal((await t.api('POST','/api/support',payload,otherCourier.token)).status,404);
});
