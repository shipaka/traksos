import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { T } from './helpers.ts';
// Synthetic moderator fixture must satisfy the real staff allowlist before config loads.
process.env.MODERATOR_PHONES = '+79997770007';
const { setup, ok } = await import('./helpers.ts');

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
  const createKey='7a777777-7777-4777-8777-777777777777';
  const keyed={...payload,createKey};
  assert.equal((await t.api('POST','/api/support',keyed,otherCourier.token)).status,404);
  const responses=await Promise.all(Array.from({length:4},()=>t.api('POST','/api/support',keyed,courier.token)));
  const keyedThreads=responses.map(ok), keyedId=keyedThreads[0].id;
  for(const row of keyedThreads){
    assert.equal(row.id,keyedId);
    assert.deepEqual(row.createReceipt,{ticketId:keyedId,createKey});
    assert.equal(row.messages.length,1);
  }
  assert.equal(keyedThreads.filter(row=>row.replayed===false).length,1);
  const inbox=await t.db.one<{n:number}>(`select count(*)::int as n from notifications
    where user_id=$1 and kind='support' and data->>'ticketId'=$2`,[admin.id,keyedId]);
  // The moderator fixture owns intake when active; count across actual recipients below.
  const deliveries=await t.db.query<{n:number}>(`select count(*)::int as n from notifications
    where kind='support' and data->>'ticketId'=$1 group by user_id`,[keyedId]);
  assert.ok(deliveries.length>0&&deliveries.every(row=>row.n===1));
  assert.ok((inbox?.n??0)<=1);
  assert.equal((await t.api('POST','/api/support',{...keyed,text:'Изменённый текст'},courier.token)).status,409);
  assert.equal((await t.api('POST','/api/support',{...keyed,deliveryId:'5a555555-5555-4555-8555-555555555555'},courier.token)).status,409);
  ok(await t.api('POST','/api/support/'+keyedId+'/close',{},courier.token));
  ok(await t.api('POST',assignmentRoute,{courierId:otherCourier.id},admin.token));
  const recovered=ok(await t.api('POST','/api/support',keyed,courier.token));
  assert.equal(recovered.id,keyedId);
  assert.equal(recovered.status,'closed');
  assert.equal(recovered.replayed,true);
  assert.equal(recovered.messages.filter((m:any)=>m.body===payload.text).length,1);
  assert.equal((await t.api('POST','/api/support',{...keyed,createKey:'8a888888-8888-4888-8888-888888888888'},courier.token)).status,404);
  const newCourierKeyed=ok(await t.api('POST','/api/support',keyed,otherCourier.token));
  assert.notEqual(newCourierKeyed.id,keyedId);

  assert.equal((await t.api('POST','/api/support',payload,courier.token)).status,404);
  assert.deepEqual(ok(await t.api('GET',`/api/support/${thread.id}`,undefined,courier.token)).delivery,thread.delivery);
  const newThread = ok(await t.api('POST','/api/support',payload,otherCourier.token));
  assert.notEqual(newThread.id,thread.id);
  await t.db.query("update users set roles=array['client']::text[] where id=$1",[otherCourier.id]);
  assert.equal((await t.api('POST','/api/support',payload,otherCourier.token)).status,404);
});


test('support pages: overdue first reply survives 200+ newer tickets, full archive and own scope', {timeout:60000},async()=>{
  const customer=await t.login('+79997770006');
  const moderator=await t.login('+79997770007');
  await t.db.query("update users set roles=array['moderator']::text[] where id=$1",[moderator.id]);
  const now=t.clock.now();
  const old=await t.db.one<{id:string;number:number}>(`
    insert into support_tickets(user_id,topic,created_at,updated_at,sla_deadline_at)
    values ($1,'Учебная просрочка',$2::timestamptz-interval '2 hours',
      $2::timestamptz-interval '2 hours',$2::timestamptz-interval '1 hour')
    returning id,number`,[customer.id,now]);
  await t.db.query(`
    insert into support_tickets(user_id,topic,created_at,updated_at,sla_deadline_at)
    select $1,'Учебное новое обращение',$2::timestamptz,$2::timestamptz,$2::timestamptz+interval '1 hour'
    from generate_series(1,205)`,[customer.id,now]);
  const oldClosed=await t.db.one<{id:string;number:number}>(`
    insert into support_tickets(user_id,topic,status,created_at,updated_at,closed_at)
    values ($1,'Учебное старое закрытое','closed',$2::timestamptz-interval '90 days',
      $2::timestamptz-interval '90 days',$2::timestamptz-interval '90 days')
    returning id,number`,[customer.id,now]);
  await t.db.query(`
    insert into support_tickets(user_id,topic,status,created_at,updated_at,closed_at)
    select $1,'Учебное закрытое','closed',$2::timestamptz,$2::timestamptz,$2::timestamptz
    from generate_series(1,205)`,[customer.id,now]);
  const staffPage='/api/admin/support/page';
  const personal='/api/support/page';
  for(const actor of [admin,moderator]){
    const first=ok(await t.api('GET',staffPage+'?status=open',undefined,actor.token));
    assert.ok(first.total>=206);
    assert.equal(first.items.length,30);
    assert.equal(first.items[0].id,old!.id);
    assert.equal(first.items[0].overdue,true,'overdue before escalation worker runs');
    const due=ok(await t.api('GET',staffPage+'?status=open&overdue=1',undefined,actor.token));
    assert.ok(due.items.some((x:any)=>x.id===old!.id));
    const search=ok(await t.api('GET',staffPage+'?status=closed&q='+oldClosed!.number,undefined,actor.token));
    assert.ok(search.items.some((x:any)=>x.id===oldClosed!.id));
  }
  const first=ok(await t.api('GET',personal+'?status=open',undefined,customer.token));
  assert.equal(first.total,206);
  assert.equal(first.items[0].id,old!.id);
  assert.ok(!('phone' in first.items[0])&&!('user_id' in first.items[0]));
  const last=ok(await t.api('GET',personal+'?status=closed&page=7',undefined,customer.token));
  assert.equal(last.total,206);
  assert.equal(last.items.length,26);
  assert.ok(last.items.some((x:any)=>x.id===oldClosed!.id));
  const privateSearch=ok(await t.api('GET',personal+'?status=open&q='+old!.number,undefined,stranger.token));
  assert.equal(privateSearch.total,0);
  assert.equal((await t.api('GET',staffPage,undefined,customer.token)).status,403);
  assert.equal((await t.api('GET',personal+'?page=0',undefined,customer.token)).status,400);
  assert.equal((await t.api('GET',personal+'?q=abc',undefined,customer.token)).status,400);
  // A reply ends current overdue status without erasing any historical breach.
  await t.db.query('update support_tickets set first_staff_reply_at=$2,sla_overdue_at=$2 where id=$1',[old!.id,now]);
  const resolved=ok(await t.api('GET',personal+'?status=open&overdue=1',undefined,customer.token));
  assert.equal(resolved.total,0);
  const oldAfterReply=ok(await t.api('GET',personal+'?status=open&q='+old!.number,undefined,customer.token));
  assert.equal(oldAfterReply.items[0].overdue,false);
  assert.ok(oldAfterReply.items[0].sla_overdue_at);
});
