// Поддержка: обращения по заявке или без неё. Пишут пользователь и сотрудники; закрыть может любой из них.

import type { Db, Queryable } from '../db/index.ts';
import type { Notifier } from './notify.ts';
import type { OrdersService } from './orders.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';
import { maskPhones } from '../util.ts';
import { createSupportTechnicalReport } from './supportTechnicalReport.ts';

export const TOPICS = ['Мастер не приехал', 'Не согласен с суммой', 'Проблема с оплатой', 'Отказ от оплаты', 'Вернуть деньги', 'Жалоба на исполнителя', 'Жалоба на клиента', 'Не работает приложение', 'Проблема с доставкой', 'Другое'];

const isStaff = (u: AuthUser) => u.roles.includes('admin') || u.roles.includes('moderator');

export class SupportService {
  /** Споры уходят и в очередь модератора — ставится при сборке приложения */
  onDispute: ((p: { userId: string; orderId: string | null; ticketId: string; text: string; topic: string }) => Promise<unknown>) | null = null;
  constructor(private db: Db, private notifier: Notifier, private orders: OrdersService, private now: () => Date) {}

  // Moderators own the first response. Admin receives intake only when no
  // moderator exists; otherwise admin is alerted once the SLA is breached.
  private intakeStaffIds = async (q: Queryable = this.db) => {
    const moderators = await q.query<{ id: string }>(
      `select id from users where status='active' and roles && '{moderator}'::text[] order by id for share`);
    if (moderators.length) return moderators.map(r => r.id);
    const admins = await q.query<{ id: string }>(
      `select id from users where status='active' and roles && '{admin}'::text[] order by id for share`);
    return admins.map(r => r.id);
  };

  /**
   * Durable, idempotent 60-minute escalation. Calls are safe across multiple
   * server instances: the locked rows, event and admin inbox all commit together.
   * A late human reply does not erase the historical SLA breach.
   */
  async tickSla() {
    const now = this.now();
    const { overdue, adminIds } = await this.db.tx(async q => {
      const overdue = await q.query<{ id: string; number: number; topic: string; sla_deadline_at: Date }>(
        `select id, number, topic, sla_deadline_at from support_tickets
          where sla_deadline_at is not null and sla_deadline_at <= $1
            and sla_overdue_at is null
            and (first_staff_reply_at is null or first_staff_reply_at > sla_deadline_at)
          order by sla_deadline_at limit 100 for update skip locked`, [now]);
      if (!overdue.length) return { overdue, adminIds: [] as string[] };
      const admins = await q.query<{ id: string }>(
        `select id from users where roles && '{admin}'::text[]`);
      for (const ticket of overdue) {
        await q.query(`update support_tickets set sla_overdue_at=$2 where id=$1`, [ticket.id, now]);
        await q.query(
          `insert into support_sla_events(ticket_id,kind,deadline_at)
             values ($1,'first_reply_overdue',$2)
             on conflict (ticket_id,kind) do nothing`,
          [ticket.id, ticket.sla_deadline_at]);
        for (const admin of admins) {
          await q.query(
            `insert into notifications(user_id,kind,title,body,data) values ($1,'support',$2,$3,$4)`,
            [admin.id, `Поддержка: просрочка №${ticket.number}`,
              `60 минут без своевременного ответа: ${ticket.topic}`,
              { ticketId: ticket.id, sla: 'first_reply_overdue' }]);
        }
      }
      return { overdue, adminIds: admins.map(a => a.id) };
    });
    // Inbox is already durable. Push/websocket can fail without losing the alert.
    for (const ticket of overdue) {
      await this.notifier.deliverStored(adminIds, {
        type: 'support', ticketId: ticket.id, sla: 'first_reply_overdue',
      }, {
        kind: 'normal', title: `Поддержка: просрочка №${ticket.number}`,
        body: `60 минут без своевременного ответа: ${ticket.topic}`,
        data: { ticketId: ticket.id, sla: 'first_reply_overdue' },
      });
    }
    return overdue.length;
  }


  async openTechnicalReport(user: AuthUser, input: unknown) {
    return createSupportTechnicalReport(this.db,user,input,this.now,
      q=>this.intakeStaffIds(q),
      (ids,notice)=>this.notifier.deliverStored(ids,{type:'support',ticketId:notice.data.ticketId},notice));
  }

  async open(user: AuthUser, p: { topic: string; text: string; orderId?: string; ledgerEntryId?: number; deliveryId?: string; createKey?: string }) {
    const text = p.text.trim();
    if (text.length < 3) throw bad('empty', 'Опишите, что случилось');
    // The stored body and notification preview share one redacted version.
    const safeText = maskPhones(text).text;
    if(p.createKey!==undefined){
      if(p.orderId!==undefined||p.ledgerEntryId!==undefined)
        throw bad('unsupported_support_create_context','Ключ создания пока доступен для общего обращения или доставки');
      if(p.deliveryId!==undefined)return this.openDeliveryKeyed(user,p.deliveryId,p.topic,safeText,p.createKey);
      return this.openStandaloneKeyed(user,p.topic,safeText,p.createKey);
    }
    if (p.deliveryId && (p.orderId || p.ledgerEntryId !== undefined)) throw bad('context', 'Выберите один контекст обращения');
    if (p.deliveryId) return this.openDelivery(user, p.deliveryId, p.topic, safeText);
    let number: number | null = null;
    // Вопрос по конкретной операции: начисление, списание, выплата — поддержка увидит её целиком
    if (p.ledgerEntryId) {
      const e = await this.db.one<{ id: number; order_id: string | null }>(
        `select id, order_id from ledger_entries where id=$1 and performer_id=$2`, [p.ledgerEntryId, user.id]);
      if (!e) throw notFound('Операция не найдена');
      // A repeated tap, browser retry or a second app instance may race with
      // the first request. The existence check and INSERT must be serialized.
      const result = await this.db.tx(async (q) => {
        await q.query('select pg_advisory_xact_lock(hashtext($1))', ['support:ledger:' + user.id + ':' + e.id]);
        const existing = await q.one<{ id: string }>(
          'select id from support_tickets where user_id=$1 and ledger_entry_id=$2 and status=$3',
          [user.id, e.id, 'open']);
        if (existing) return { id: existing.id, number: 0, created: false };
        const created = await q.one<{ id: string; number: number }>(
          `insert into support_tickets(user_id, order_id, topic, ledger_entry_id, sla_deadline_at)
             values ($1,$2,$3,$4,$5) returning id, number`,
          [user.id, e.order_id, p.topic.slice(0, 80), e.id,
            new Date(this.now().getTime() + 3_600_000)]);
        // Never commit an empty support ticket if its initial message fails.
        await q.query('insert into support_messages(ticket_id, sender_id, body) values ($1,$2,$3)',
          [created!.id, user.id, safeText]);
        return { id: created!.id, number: created!.number, created: true };
      });
      if (!result.created) {
        await this.post(user, result.id, text);
        return this.thread(user, result.id);
      }
      const t = result;
      await this.notifier.notify(await this.intakeStaffIds(), { type: 'support', ticketId: t!.id }, {
        kind: 'normal', title: `Обращение №${t!.number}: вопрос по операции`,
        body: maskPhones(`${user.name ?? user.phone}: ${safeText.slice(0, 100)}`).text,
        data: { ticketId: t!.id },
      });
      return this.thread(user, t!.id);
    }
    let uniqueTicket: { id: string; number: number } | null = null;
    if (p.orderId) {
      const o = await this.orders.mustSee(user, p.orderId);
      if (!this.orders.actorOf(user, o)) throw forbidden('Позвать поддержку могут участники заявки');
      number = o.number;
      // One open thread per customer + order. All concurrent requests serialize
      // before the SELECT/INSERT; no silent duplicate conversations are created.
      const result = await this.db.tx(async (q) => {
        await q.query('select pg_advisory_xact_lock(hashtext($1))', ['support:order:' + user.id + ':' + p.orderId]);
        const existing = await q.one<{ id: string }>(
          'select id from support_tickets where user_id=$1 and order_id=$2 and status=$3',
          [user.id, p.orderId, 'open']);
        if (existing) return { id: existing.id, number: 0, created: false };
        const created = await q.one<{ id: string; number: number }>(
          `insert into support_tickets(user_id, order_id, topic, sla_deadline_at)
             values ($1,$2,$3,$4) returning id, number`,
          [user.id, p.orderId, p.topic.slice(0, 80),
            new Date(this.now().getTime() + 3_600_000)]);
        // Never commit an empty support ticket if its initial message fails.
        await q.query('insert into support_messages(ticket_id, sender_id, body) values ($1,$2,$3)',
          [created!.id, user.id, safeText]);
        return { id: created!.id, number: created!.number, created: true };
      });
      if (!result.created) {
        await this.post(user, result.id, text);
        return this.thread(user, result.id);
      }
      uniqueTicket = { id: result.id, number: result.number };
    }
    const t = uniqueTicket ?? await this.db.tx(async q => {
      const created = await q.one<{ id: string; number: number }>(
        `insert into support_tickets(user_id, order_id, topic, sla_deadline_at)
           values ($1,$2,$3,$4) returning id, number`,
        [user.id, null, p.topic.slice(0, 80), new Date(this.now().getTime() + 3_600_000)]);
      await q.query('insert into support_messages(ticket_id, sender_id, body) values ($1,$2,$3)',
        [created!.id, user.id, safeText]);
      return created!;
    });
    if (p.orderId) {
      await this.orders.event(this.db, p.orderId, user.id, 'support_called', { ticket: t!.number, topic: p.topic });
      await this.orders.systemMessage(p.orderId, `Подключили поддержку (обращение №${t!.number}). Первый ответ специалиста — в течение часа.`);
    }
    if (/спор|не согласен/i.test(p.topic) && this.onDispute) await this.onDispute({ userId: user.id, orderId: p.orderId ?? null, ticketId: t!.id, text, topic: p.topic });
    await this.notifier.notify(await this.intakeStaffIds(), { type: 'support', ticketId: t!.id }, {
      kind: 'normal', title: maskPhones(`Обращение №${t!.number}: ${p.topic}`).text,
      body: maskPhones(`${user.name ?? user.phone}${number ? ` · заявка №${number}` : ''}: ${safeText.slice(0, 100)}`).text,
      data: { ticketId: t!.id },
    });
    return this.thread(user, t!.id);
  }

  /** A standalone request has no order/ledger/delivery side effects.
   * Keep the initial message, durable staff inbox and retry identity atomic. */
  private async openStandaloneKeyed(user:AuthUser,topic:string,safeText:string,key:string){
    if(this.db.driver!=='pg')throw bad('support_create_key_unavailable','Безопасное создание недоступно');
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key))
      throw bad('invalid_support_create_key');
    const createKey=key.toLowerCase(),storedTopic=topic.slice(0,80);
    const result=await this.db.tx(async q=>{
      await q.query('select pg_advisory_xact_lock(hashtext($1))',['support:standalone:'+user.id+':'+createKey]);
      const actor=await q.one("select id from users where id=$1 and status='active' and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share",[user.id]);
      if(!actor)throw forbidden();
      const existing=await q.one<{id:string;topic:string;body:string|null}>(`select t.id,t.topic,
        (select m.body from support_messages m where m.ticket_id=t.id order by m.id limit 1) as body
        from support_tickets t where t.user_id=$1 and t.standalone_create_key=$2::uuid for update`,[user.id,createKey]);
      if(existing){
        if(existing.topic!==storedTopic||existing.body!==safeText)
          throw conflict('support_create_key_conflict','Ключ уже использован для другого обращения');
        return {id:existing.id,replayed:true as const};
      }
      const ticket=await q.one<{id:string;number:number}>(`insert into support_tickets
        (user_id,topic,standalone_create_key,sla_deadline_at) values ($1,$2,$3::uuid,$4) returning id,number`,
        [user.id,storedTopic,createKey,new Date(this.now().getTime()+3600000)]);
      if(!ticket)throw Error('support_ticket_not_created');
      await q.query('insert into support_messages(ticket_id,sender_id,body) values ($1,$2,$3)',[ticket.id,user.id,safeText]);
      const ids=[...new Set(await this.intakeStaffIds(q))];
      const notice={kind:'normal' as const,title:maskPhones(`Обращение №${ticket.number}: ${storedTopic}`).text,
        body:maskPhones(`${user.name??user.phone}: ${safeText.slice(0,100)}`).text,data:{ticketId:ticket.id}};
      for(const id of ids)await q.query(`insert into notifications(user_id,kind,title,body,data)
        values ($1,'support',$2,$3,$4)`,[id,notice.title,notice.body,notice.data]);
      return {id:ticket.id,replayed:false as const,ids,notice};
    });
    if(!result.replayed){
      try{await this.notifier.deliverStored(result.ids,{type:'support',ticketId:result.id},result.notice);}catch{}
    }
    const thread=await this.thread(user,result.id);
    return {...thread,createReceipt:{ticketId:result.id,createKey},replayed:result.replayed};
  }

  private async openDeliveryKeyed(user:AuthUser,deliveryId:string,topic:string,safeText:string,key:string){
    if(this.db.driver!=='pg')throw bad('support_create_key_unavailable','Безопасное создание недоступно');
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key))
      throw bad('invalid_support_create_key');
    const createKey=key.toLowerCase(),storedTopic=topic.slice(0,80),contextId=deliveryId.toLowerCase();
    const result=await this.db.tx(async q=>{
      await q.query('select pg_advisory_xact_lock(hashtext($1))',['support:delivery:'+user.id+':'+createKey]);
      const actor=await q.one("select id from users where id=$1 and status='active' and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share",[user.id]);
      if(!actor)throw forbidden();
      // Historical replay discloses only the actor's own existing ticket.
      // No new message or delivery mutation after reassignment.
      const existing=await q.one<{id:string;delivery_id:string;topic:string;body:string|null}>(`select t.id,t.delivery_id,t.topic,
        (select m.body from support_messages m where m.ticket_id=t.id order by m.id limit 1) as body
        from support_tickets t where t.user_id=$1 and t.delivery_create_key=$2::uuid for update`,[user.id,createKey]);
      if(existing){
        if(existing.delivery_id!==contextId||existing.topic!==storedTopic||existing.body!==safeText)
          throw conflict('support_create_key_conflict','Ключ уже использован для другого обращения');
        return {id:existing.id,replayed:true as const};
      }
      const delivery=await q.one<{number:number}>(`select o.number from shop_courier_deliveries d join shop_orders o on o.id=d.shop_order_id
        where d.id=$1 and d.courier_id=$2 and exists(select 1 from users u where u.id=$2 and 'courier'=any(u.roles))
        for update of d`,[contextId,user.id]);
      if(!user.roles.includes('courier')||!delivery)throw notFound('Доставка не назначена этому курьеру');
      const ticket=await q.one<{id:string;number:number}>(`insert into support_tickets
        (user_id,delivery_id,delivery_number,topic,delivery_create_key,sla_deadline_at)
        values ($1,$2,$3,$4,$5::uuid,$6) returning id,number`,
        [user.id,contextId,delivery.number,storedTopic,createKey,new Date(this.now().getTime()+3600000)]);
      if(!ticket)throw Error('support_ticket_not_created');
      await q.query('insert into support_messages(ticket_id,sender_id,body) values ($1,$2,$3)',[ticket.id,user.id,safeText]);
      const ids=[...new Set(await this.intakeStaffIds(q))];
      const notice={kind:'normal' as const,title:maskPhones(`Обращение №${ticket.number}: ${storedTopic}`).text,
        body:safeText.slice(0,100),data:{ticketId:ticket.id}};
      for(const id of ids)await q.query(`insert into notifications(user_id,kind,title,body,data)
        values ($1,'support',$2,$3,$4)`,[id,notice.title,notice.body,notice.data]);
      return {id:ticket.id,replayed:false as const,ids,notice};
    });
    if(!result.replayed){
      try{await this.notifier.deliverStored(result.ids,{type:'support',ticketId:result.id},result.notice);}catch{}
    }
    const thread=await this.thread(user,result.id);
    return {...thread,createReceipt:{ticketId:result.id,createKey},replayed:result.replayed};
  }

  private async openDelivery(user: AuthUser, deliveryId: string, topic: string, safeText: string) {
    // The assignment and ticket creation share a transaction; reassignment
    // cannot occur between the ownership check and the initial message.
    const result = await this.db.tx(async q => {
      const delivery = await q.one<{ number: number }>(
        `select o.number from shop_courier_deliveries d join shop_orders o on o.id=d.shop_order_id
          where d.id=$1 and d.courier_id=$2 and exists(
            select 1 from users u where u.id=$2 and u.status='active' and u.deleted_at is null
              and u.delete_requested_at is null and u.admin_preview_until is null and 'courier'=any(u.roles))
          for update of d`, [deliveryId, user.id]);
      if (!user.roles.includes('courier') || !delivery) throw notFound('Доставка не назначена этому курьеру');
      const created = await q.one<{ id: string; number: number }>(
        `insert into support_tickets(user_id, delivery_id, delivery_number, topic, sla_deadline_at)
          values ($1,$2,$3,$4,$5) returning id, number`,
        [user.id, deliveryId, delivery.number, topic.slice(0, 80), new Date(this.now().getTime() + 3_600_000)]);
      await q.query('insert into support_messages(ticket_id, sender_id, body) values ($1,$2,$3)',
        [created!.id, user.id, safeText]);
      return created!;
    });
    await this.notifier.notify(await this.intakeStaffIds(), { type: 'support', ticketId: result.id }, {
      kind: 'normal', title: maskPhones(`Обращение №${result.number}: ${topic}`).text,
      body: safeText.slice(0, 100), data: { ticketId: result.id },
    });
    return this.thread(user, result.id);
  }

  async post(user: AuthUser, ticketId: string, body: string, requestKey?: string) {
    await this.mustSee(user, ticketId);
    const text = body.trim();
    if (!text) throw bad('empty', 'Пустое сообщение');
    const safeText = maskPhones(text).text;
    if(requestKey!==undefined&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestKey))throw bad('invalid_support_request_key');
    const delivery = await this.db.tx(async q => {
      const locked = await q.one<{ status: string; user_id: string; number: number; assignee_id: string | null }>(
        'select status, user_id, number, assignee_id from support_tickets where id=$1 for update', [ticketId]);
      if (!locked) throw notFound('Обращение не найдено');
      const staff = locked.user_id !== user.id;
      if (staff) {
        const currentStaff = await q.one<{ id: string }>(
          "select id from users where id=$1 and status='active' and roles && '{admin,moderator}'::text[] for share",
          [user.id]);
        if (!currentStaff || !isStaff(user)) throw forbidden();
      }
      // Only a live authorized actor can replay a keyed message. Check the
      // receipt while holding the same ticket lock used by post() and close().
      if(requestKey!==undefined){
        const actor=await q.one("select id from users where id=$1 and status='active' and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share",[user.id]);
        if(!actor)throw forbidden();
        const receipt=await q.one<{body:string;from_staff:boolean}>(`select body,from_staff from support_messages
          where ticket_id=$1 and sender_id=$2 and request_key=$3::uuid`,[ticketId,user.id,requestKey]);
        if(receipt){
          if(receipt.body!==(staff?text:safeText)||receipt.from_staff!==staff)
            throw conflict('support_request_key_conflict','Ключ сообщения уже использован для другого текста');
          return null;
        }
      }
      if (locked.status === 'closed')
        throw conflict('closed', 'Обращение закрыто — создайте новое');
      // A former or blocked employee must not receive a new private reply.
      const assignee = locked.assignee_id ? await q.one<{ id: string }>(
        "select id from users where id=$1 and status='active' and roles && '{admin,moderator}'::text[] for share",
        [locked.assignee_id]) : null;
      const postedAt = this.now();
      await q.query(`insert into support_messages(ticket_id, sender_id, from_staff, body, request_key)
        values ($1,$2,$3,$4,$5::uuid)`, [ticketId, user.id, staff, staff ? text : safeText, requestKey??null]);
      await q.query(`update support_tickets
        set updated_at=$2, assignee_id=$3,
            first_staff_reply_at=case when $4::boolean then coalesce(first_staff_reply_at,$2::timestamptz)
               else first_staff_reply_at end where id=$1`,
        [ticketId, postedAt, assignee?.id ?? (staff ? user.id : null), staff]);
      const ids = staff ? [locked.user_id] :
        assignee ? [assignee.id] : await this.intakeStaffIds(q);
      const title = staff ? `Поддержка ответила · №${locked.number}` : `Новое сообщение · №${locked.number}`;
      const msg = { kind: 'normal' as const, title, body: safeText.slice(0, 120), data: { ticketId } };
      // Persist the message, first-response timestamp and inbox in one commit.
      for (const id of ids) {
        await q.query(`insert into notifications(user_id,kind,title,body,data)
          values ($1,'support',$2,$3,$4)`, [id, msg.title, msg.body, msg.data]);
      }
      return { ids, msg };
    });
    // The inbox is durable even when an optional live delivery fails.
    if(delivery)await this.notifier.deliverStored(delivery.ids, { type: 'support', ticketId }, delivery.msg)
      .catch(() => {});
    const thread=await this.thread(user,ticketId);
    return requestKey===undefined?thread:{...thread,messageReceipt:{requestKey:requestKey.toLowerCase(),ticketId}};
  }

  async close(user: AuthUser, ticketId: string) {
    const t = await this.mustSee(user, ticketId);
    // post() takes the same row lock. Concurrent close/close and close/post
    // therefore serialize, with exactly one closure event on success.
    const closedNow = await this.db.tx(async q => {
      const locked = await q.one<{ status: string }>(
        'select status from support_tickets where id=$1 for update', [ticketId]);
      if (!locked) throw notFound('Обращение не найдено');
      if (locked.status === 'closed') return false;
      const at = this.now();
      await q.query(`update support_tickets set status='closed', closed_at=$2, closed_by=$3, updated_at=$2 where id=$1`,
        [ticketId, at, user.id]);
      await q.query(`insert into support_messages(ticket_id, sender_id, from_staff, body) values ($1,null,false,$2)`,
        [ticketId, isStaff(user) && t.user_id !== user.id
          ? 'Поддержка закрыла обращение. Если вопрос остался — напишите новое.' : 'Обращение закрыто.']);
      if (t.user_id !== user.id) {
        // Durable inbox belongs to the same commit as the terminal state and
        // its system message. A second close cannot create a second alert.
        await q.query(`insert into notifications(user_id,kind,title,body,data)
          values ($1,'support',$2,$3,$4)`,
          [t.user_id, `Обращение №${t.number} закрыто`,
            'Если вопрос остался — напишите новое', { ticketId }]);
      }
      return true;
    });
    if (closedNow && t.user_id !== user.id) {
      // Alert already exists in the user's inbox. Optional push failure
      // must never turn the successful closure into a duplicate retry.
      await this.notifier.deliverStored([t.user_id], { type: 'support', ticketId }, {
        kind: 'normal', title: `Обращение №${t.number} закрыто`,
        body: 'Если вопрос остался — напишите новое', data: { ticketId },
      });
    }
    return this.thread(user, ticketId);
  }

  async mine(user: AuthUser) {
    return this.db.query(
      `select t.id, t.number, t.topic, t.status, t.order_id, o.number as order_number, t.delivery_id, t.delivery_number, t.created_at, t.updated_at,
              (select body from support_messages m where m.ticket_id=t.id order by m.id desc limit 1) as last
         from support_tickets t left join orders o on o.id=t.order_id where t.user_id=$1 order by t.updated_at desc limit 50`, [user.id]);
  }

  /** Неотвеченные обращения — по ближайшему сроку первого ответа; затем ожидающие сотрудника. */
  async queue(status: 'open' | 'closed' = 'open') {
    return this.db.query(
      `select t.id, t.number, t.topic, t.status, t.order_id, o.number as order_number, t.delivery_id, t.delivery_number, t.created_at, t.updated_at,
              u.id as user_id, u.name, u.phone, a.name as assignee_name,
              t.sla_deadline_at, t.first_staff_reply_at, t.sla_overdue_at,
              (select body from support_messages m where m.ticket_id=t.id order by m.id desc limit 1) as last,
              (select not from_staff from support_messages m where m.ticket_id=t.id and m.sender_id is not null order by m.id desc limit 1) as waiting
         from support_tickets t join users u on u.id=t.user_id left join orders o on o.id=t.order_id left join users a on a.id=t.assignee_id
        where t.status=$1
        order by case when t.status='open' and t.first_staff_reply_at is null and t.sla_deadline_at is not null then 0 else 1 end,
          case when t.status='open' and t.first_staff_reply_at is null then t.sla_deadline_at end asc nulls last,
          waiting desc nulls last, t.updated_at desc, t.id asc limit 200`, [status]);
  }

  /** Paged read model. Legacy array routes keep their installed-client contract.
   * Count, SLA classification and rows come from the same statement snapshot. */
  async page(user: AuthUser, staff: boolean, status: 'open' | 'closed', page: number, number: string, overdueOnly: boolean) {
    if (staff && !isStaff(user)) throw forbidden('Недоступная очередь');
    const size = 30;
    const now = this.now();
    const ordering = status==='open'
      ? 'first_pending desc, priority_deadline asc nulls last, waiting desc nulls last, updated_at desc, id desc'
      : 'updated_at desc, id desc';
    const result = await this.db.one<{ total: number; rows: any[] }>(`
      with scoped as (
        select t.id,t.number,t.topic,t.status,t.order_id,o.number as order_number,t.delivery_id,t.delivery_number,
          t.created_at,t.updated_at,t.sla_deadline_at,t.first_staff_reply_at,t.sla_overdue_at,
          ${staff ? 'u.id as user_id,u.name,u.phone,a.name as assignee_name,' : ''}
          (select body from support_messages m where m.ticket_id=t.id order by m.id desc limit 1) as last,
          (select not from_staff from support_messages m where m.ticket_id=t.id and m.sender_id is not null order by m.id desc limit 1) as waiting,
          (t.status='open' and t.first_staff_reply_at is null) as first_pending,
          case when t.status='open' and t.first_staff_reply_at is null then t.sla_deadline_at end as priority_deadline,
          (t.status='open' and t.first_staff_reply_at is null and t.sla_deadline_at is not null and t.sla_deadline_at<=$5) as overdue
        from support_tickets t left join orders o on o.id=t.order_id
        ${staff ? 'join users u on u.id=t.user_id left join users a on a.id=t.assignee_id' : ''}
        where t.status=$2 and ($3::text='' or t.number::text=$3 or o.number::text=$3 or t.delivery_number::text=$3)
          and exists(select 1 from users actor where actor.id=$1 and actor.status='active'
            and actor.deleted_at is null and actor.delete_requested_at is null
            ${staff ? "and actor.admin_preview_until is null and actor.roles && '{admin,moderator}'::text[]" : ''})
          ${staff ? '' : 'and t.user_id=$1'}
      ), filtered as (
        select * from scoped where not $4::boolean or overdue
      ), page_rows as (
        select * from filtered order by ${ordering} limit $6 offset $7
      )
      select (select count(*)::int from filtered) as total,
        coalesce(jsonb_agg(to_jsonb(p) order by ${ordering}),'[]'::jsonb) as rows from page_rows p
    `,[user.id,status,number,overdueOnly,now,size,(page-1)*size]);
    return {status,page,pageSize:size,total:result?.total??0,items:result?.rows??[],serverNow:now.toISOString()};
  }

  async thread(user: AuthUser, ticketId: string, diagnosticsEnabled = false) {
    const t = await this.mustSee(user, ticketId);
    const messages = await this.db.query(
      `select m.id::int as id, m.body, m.from_staff, m.created_at, m.sender_id, u.name as sender_name
         from support_messages m left join users u on u.id=m.sender_id where m.ticket_id=$1 order by m.id`, [ticketId]);
    const order = t.order_id ? await this.db.one('select id, number, status, service from orders where id=$1', [t.order_id]) : null;
    const author = isStaff(user) ? await this.db.one('select id, name, phone from users where id=$1', [t.user_id]) : null;
    // A moderator may answer a user's ticket but must not receive that user's
    // private ledger entry. The ticket owner and an administrator retain their
    // existing right to inspect the linked operation.
    const canReadLedger = t.user_id === user.id || user.roles.includes('admin');
    const entry = canReadLedger && t.ledger_entry_id ? await this.db.one(
      `select l.id::int as id, l.kind, l.amount, l.note, l.account, l.created_at, o.number as order_number
         from ledger_entries l left join orders o on o.id=l.order_id where l.id=$1`, [t.ledger_entry_id]) : null;
    // Advisory UI capability only. The separate diagnostic routes always
    // recheck ticket ownership and live actor state inside their transaction.
    let diagnosticCapability: { read: true; attach: boolean } | undefined;
    if (diagnosticsEnabled && this.db.driver === 'pg' && user.status === 'active'
      && (t.user_id === user.id || user.roles.includes('admin'))) {
      const live = await this.db.one<{ roles: string[] }>(
        `select roles from users where id=$1 and status='active'
          and deleted_at is null and delete_requested_at is null and admin_preview_until is null`, [user.id]);
      if (live && (t.user_id === user.id || (user.roles.includes('admin') && live.roles.includes('admin'))))
        diagnosticCapability = { read: true, attach: t.user_id === user.id && t.status === 'open' };
    }
    return { id: t.id, number: t.number, topic: t.topic, status: t.status,
      messageRequestKeys: true,
      ...(diagnosticCapability ? { diagnosticCapability } : {}),
      createdAt: t.created_at, slaDeadlineAt: t.sla_deadline_at,
      firstStaffReplyAt: t.first_staff_reply_at, slaOverdueAt: t.sla_overdue_at,
      order, author, messages, entry,
      ...(t.delivery_number != null ? { delivery: { id: t.delivery_id, number: t.delivery_number } } : {}) };
  }

  private async mustSee(user: AuthUser, ticketId: string) {
    const t = await this.db.one('select * from support_tickets where id=$1', [ticketId]);
    if (!t) throw notFound('Обращение не найдено');
    if (t.user_id !== user.id && !isStaff(user)) throw forbidden();
    return t;
  }
}
