// Мастер на заявке: «Опаздываю», отметки на месте, проверка подсказки с консультации,
// карточка клиента (метки других исполнителей), уточнение машины, «не брать заявки этого клиента».

import type { Db } from '../db/index.ts';
import type { Notifier } from './notify.ts';
import type { OrdersService } from './orders.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';

export const SITE_FLAGS: Record<string, string> = {
  waited: 'Ждал клиента',
  client_left: 'Клиент отъехал',
  loading: 'Работал во время погрузки',
  gate: 'Долгий въезд, досмотр',
  price_dispute: 'Спор о цене',
};

export class OnsiteService {
  constructor(private db: Db, private notifier: Notifier, private orders: OrdersService) {}

  private async mine(user: AuthUser, orderId: string) {
    const o = await this.db.one('select * from orders where id=$1', [orderId]);
    if (!o) throw notFound('Заявка не найдена');
    if (o.performer_id !== user.id) throw forbidden('Это не ваша заявка');
    return o;
  }

  /** «Опаздываю»: клиент сразу видит новое время */
  async late(user: AuthUser, orderId: string, minutes: number) {
    const o=await this.db.tx(async q=>{
      const locked=await q.one<any>('select * from orders where id=$1 for update',[orderId]);
      if(!locked)throw notFound('Заявка не найдена');
      if(locked.performer_id!==user.id)throw forbidden('Это не ваша заявка');
      if(!['accepted','en_route'].includes(locked.status))
        throw conflict('bad_status','Опоздание отмечают до приезда');
      await q.query('update orders set late_minutes=late_minutes+$2 where id=$1',[orderId,minutes]);
      await this.orders.event(q,orderId,user.id,'late',{minutes});
      return locked;
    });
    const text = `Исполнитель предупредил: задерживается на ${minutes} мин.`;
    await this.orders.systemMessage(orderId, text + (minutes <= 40 ? ' До 40 минут для грузовых — в пределах нормы.' : ''));
    await this.notifier.notify(await this.orders.customerRecipientsForOrder(orderId), { type: 'order', orderId, status: o.status },
      { kind: 'normal', title: 'Мастер задерживается', body: `Заявка №${o.number}: +${minutes} мин`, data: { orderId } });
    return this.orders.view(user, orderId);
  }

  /** Отметки на месте: ожидание, погрузка, въезд — попадут в карточку клиента */
  async flags(user: AuthUser, orderId: string, flags: string[]) {
    const clean=[...new Set(flags.filter(f=>f in SITE_FLAGS))];
    await this.db.tx(async q=>{
      const o=await q.one<any>('select * from orders where id=$1 for update',[orderId]);
      if(!o)throw notFound('Заявка не найдена');
      if(o.performer_id!==user.id)throw forbidden('Это не ваша заявка');
      if(!['arrived','working','awaiting_confirmation','completed'].includes(o.status))
        throw conflict('bad_status','Отметки ставят после приезда');
      await q.query('update orders set site_flags=$2 where id=$1',[orderId,clean]);
      await this.orders.event(q,orderId,user.id,'site_flags',{flags:clean});
    });
    return this.orders.view(user, orderId);
  }

  /** Совпала ли подсказка мастера по телефону — для его точности, без штрафов */
  async hintCheck(user: AuthUser, orderId: string, result: 'yes' | 'part' | 'no') {
    await this.db.tx(async q=>{
      const o=await q.one<any>('select * from orders where id=$1 for update',[orderId]);
      if(!o)throw notFound('Заявка не найдена');
      if(o.performer_id!==user.id)throw forbidden('Это не ваша заявка');
      if(!o.consult_of)throw bad('no_hint','В этой заявке не было консультации');
      await q.query('update orders set hint_check=$2 where id=$1',[orderId,result]);
      await this.orders.event(q,orderId,user.id,'hint_checked',{result});
    });
    return this.orders.view(user, orderId);
  }

  /** Клиент и машина глазами исполнителя: без сумм, только то, что нужно для работы */
  async clientCard(user: AuthUser, orderId: string) {
    const o = await this.db.one('select * from orders where id=$1', [orderId]);
    if (!o) throw notFound();
    const allowed = o.performer_id === user.id
      || !!(await this.db.one(`select 1 from order_dispatch where order_id=$1 and performer_id=$2 and status in ('ringing','bidding')`, [orderId, user.id]));
    if (!allowed) throw forbidden();
    const client = await this.db.one(`select id, name, company_name, company_inn, rating::float as rating, rating_count, created_at from users where id=$1`, [o.client_id]);
    // Метки исполнителей: из отзывов о клиенте и отметок на месте
    const tags = await this.db.query<{ tag: string; n: number }>(
      `select tag, count(*)::int n from reviews r, unnest(r.tags) tag where r.target_id=$1 and not r.hidden group by tag order by n desc`, [o.client_id]);
    const site = await this.db.query<{ flag: string; n: number }>(
      `select flag, count(*)::int n from orders x, unnest(x.site_flags) flag where x.client_id=$1 group by flag order by n desc`, [o.client_id]);
    const stats = await this.db.one<{ done: number; performers: number }>(
      `select count(*) filter (where status='completed')::int done, count(distinct performer_id) filter (where status='completed')::int performers
         from orders where client_id=$1`, [o.client_id]);
    const vehicle = o.vehicle_id ? await this.db.one(
      `select v.id, v.brand, v.model, v.year, v.plate, v.trailer_plate, v.axles, v.fixed_at, u.name as fixed_by_name
         from vehicles v left join users u on u.id=v.fixed_by where v.id=$1 and v.owner_id=$2`, [o.vehicle_id, o.client_id]) : null;
    const history = o.vehicle_id ? await this.db.query(
      `select x.id, x.number, x.service, x.status, x.created_at, x.result, x.result_note, x.consult_hint, x.performer_id = $2 as mine, u.name as performer_name
         from orders x left join users u on u.id=x.performer_id
        where x.vehicle_id=$1 and x.id<>$3 and x.client_id=$4 and x.status in ('completed','awaiting_confirmation') order by x.created_at desc limit 30`,
      [o.vehicle_id, user.id, orderId, o.client_id]) : [];
    const blocked = !!(await this.db.one('select 1 from performer_blocks where performer_id=$1 and client_id=$2', [user.id, o.client_id]));
    return {
      client, stats, blocked,
      marks: [...tags.map((t) => ({ label: t.tag, n: t.n, tone: /Задержал|Спорил|ждать|Без пропуска/.test(t.tag) ? 'warn' : 'good' })),
        ...site.map((s) => ({ label: SITE_FLAGS[s.flag] ?? s.flag, n: s.n, tone: 'warn' }))],
      vehicle: vehicle ?? { brand: o.brand, model: o.model, year: o.year, plate: null, from: 'order' },
      history,
    };
  }

  /** Мастер на месте уточняет машину: следующий приедет подготовленным */
  /** «Нужна запчасть»: мастер ждёт (оплачивается ожидание), уедет и вернётся, или эвакуатор. Выбирает клиент или мастер. */
  async part(user: AuthUser, orderId: string, mode: 'wait' | 'resume' | 'return' | 'tow') {
    // Serialize button clicks, QR revocation and status transitions around a
    // single order row. Charging waiting twice would be a financial defect.
    const result=await this.db.tx(async q=>{
      const o=await q.one<any>('select * from orders where id=$1 for update',[orderId]);
      if(!o)throw notFound('Заявка не найдена');
      if(o.performer_id!==user.id && o.client_id!==user.id){
        if(o.created_by!==user.id)throw forbidden('Это не ваша заявка');
        const linked=await q.one<{ok:number}>(`select 1 as ok
          from users u join vehicles v on v.owner_id=u.owner_id and v.driver_id=u.id
          where u.id=$1 and u.owner_id=$2 and 'driver'=any(u.roles)
            and ($3::uuid is null or v.id=$3)
          limit 1 for share of v`,[user.id,o.client_id,o.vehicle_id]);
        if(!linked)throw forbidden('Водитель больше не закреплён за машиной этой заявки');
      }
      if(!['arrived','working'].includes(o.status))
        throw conflict('bad_status','Это решают на месте, во время работы');
      // An identical retry must never count waiting twice or write another
      // system message, including when the first HTTP response was lost.
      if(mode==='wait'&&o.wait_started_at || mode!=='resume' && mode!=='wait' &&
        !o.wait_started_at && o.part_mode===mode)
        return {o,message:null as any};
      if(mode==='resume'&&!o.wait_started_at)
        throw conflict('not_waiting','Ожидание не идёт');
      const now=new Date();
      const min=o.wait_started_at && mode!=='wait'
        ? Math.max(1,Math.round((now.getTime()-new Date(o.wait_started_at).getTime())/60_000))
        : 0;
      if(mode==='resume'){
        await q.query('update orders set wait_minutes=wait_minutes+$2,wait_started_at=null where id=$1',
          [orderId,min]);
      }else{
        await q.query(`update orders set wait_minutes=wait_minutes+$3,part_mode=$2,
          wait_started_at=case when $2='wait' then coalesce(wait_started_at,now())
            else null end where id=$1`,[orderId,mode,min]);
      }
      const p=mode==='wait'
        ? await q.one<{extras:any}>('select extras from performer_profiles where user_id=$1',[o.performer_id])
        : null;
      const rate=p?.extras?.waitRate;
      const text=mode==='resume'
        ? `Запчасть на месте — работа продолжается. Ожидание: ${min} мин.`
        : mode==='wait'
          ? `Нужна запчасть — мастер ждёт. Таймер на «ожидании»${rate ? ` по ставке ${(rate/100).toLocaleString('ru-RU')} ₽/ч` : ''}. Привезли не ту деталь — ожидание продолжается.`
          : mode==='return'
            ? 'Нужна запчасть — мастер закроет текущую работу и вернётся, когда деталь будет на месте. Возвращение — новый выезд.'
            : 'Нужна запчасть — мастер закроет работу с диагнозом, клиент вызывает эвакуатор.';
      await this.orders.event(q,orderId,user.id,'part',{mode});
      const message=await q.one<any>(
        `insert into chat_messages(order_id,sender_id,kind,body)
          values($1,null,'system',$2)
          returning id,order_id,sender_id,kind,body,created_at`,[orderId,text]);
      return {o,message};
    });
    if(!result.message)return this.orders.view(user,orderId);
    // Both the order, audit and chat are already committed. Push is optional:
    // it must not invite a user retry that would duplicate a waiting charge.
    this.notifier.live(await this.orders.participants(orderId),
      {type:'chat',message:result.message});
    await this.notifier.notify(
      [...await this.orders.customerRecipientsForOrder(orderId),result.o.performer_id]
        .filter((x:string)=>x && x!==user.id),
      {type:'order',orderId,status:result.o.status},
      {kind:'normal',title:'Нужна запчасть',
        body:{wait:'Мастер ждёт, таймер на ожидании',resume:'Работа продолжается',
          return:'Мастер вернётся с запчастью',tow:'Эвакуатор'}[mode],
        data:{orderId}})
      .catch(e=>console.warn('[onsite part notify]',e));
    return this.orders.view(user,orderId);
  }

  /** «Причина найдена, на месте не исправить» — мастер советует сервис-партнёр; клиенту там скидка */
  async recommend(user: AuthUser, orderId: string, centerId: string | null) {
    const result=await this.db.tx(async q=>{
      const o=await q.one<any>('select * from orders where id=$1 for update',[orderId]);
      if(!o)throw notFound('Заявка не найдена');
      if(o.performer_id!==user.id)throw forbidden('Это не ваша заявка');
      if(!['arrived','working','awaiting_confirmation','completed'].includes(o.status))
        throw conflict('bad_status','Советовать сервис можно после приезда');
      const center=centerId
        ? await q.one<{id:string;name:string}>(
            "select id,name from service_centers where id=$1 and verification='approved'",
            [centerId])
        : null;
      if(centerId&&!center)throw notFound('Сервис не найден');
      if((o.recommended_center_id??null)===(centerId??null))
        return {o,center,message:null as any,changed:false};
      await q.query('update orders set recommended_center_id=$2 where id=$1',[orderId,centerId]);
      if(!center)return {o,center,message:null as any,changed:true};
      await this.orders.event(q,orderId,user.id,'service_recommended',{centerId});
      const message=await q.one<any>(
        `insert into chat_messages(order_id,sender_id,kind,body)
          values($1,null,'system',$2)
          returning id,order_id,sender_id,kind,body,created_at`,
        [orderId,`Мастер советует сервис «${center.name}» — запишитесь из заявки, будет скидка.`]);
      return {o,center,message,changed:true};
    });
    if(result.message&&result.center){
      this.notifier.live(await this.orders.participants(orderId),
        {type:'chat',message:result.message});
      await this.notifier.notify(await this.orders.customerRecipientsForOrder(orderId),
        {type:'order',orderId,status:result.o.status},
        {kind:'normal',title:'Мастер советует сервис',
          body:`«${result.center.name}» — со скидкой по совету мастера`,data:{orderId}})
        .catch(e=>console.warn('[onsite recommend notify]',e));
    }
    return this.orders.view(user,orderId);
  }

  async fixVehicle(user: AuthUser, orderId: string, v: { brand?: string; model?: string | null; year?: number | null; axles?: number | null }) {
    await this.db.tx(async q => {
      // A finished mechanic must never rewrite the owner's garage later,
      // especially when the vehicle has moved to another fleet.
      const o=await q.one<any>('select * from orders where id=$1 for update',[orderId]);
      if(!o)throw notFound('Заявка не найдена');
      if(o.performer_id!==user.id)throw forbidden('Это не ваша заявка');
      if(!['arrived','working','awaiting_confirmation'].includes(o.status))
        throw conflict('bad_status','Уточнять машину можно во время работ, до закрытия заявки');
      if(o.vehicle_id) {
        const vehicle=await q.one<{owner_id:string}>(
          'select owner_id from vehicles where id=$1 for update',[o.vehicle_id]);
        if(!vehicle||vehicle.owner_id!==o.client_id)
          throw conflict('vehicle_owner_changed','Машина больше не принадлежит заказчику этой заявки');
        await q.query(
          `update vehicles set brand=coalesce($2,brand),model=coalesce($3,model),
            year=coalesce($4,year),axles=coalesce($5,axles),
            fixed_by=$6,fixed_at=now() where id=$1`,
          [o.vehicle_id,v.brand??null,v.model??null,v.year??null,v.axles??null,user.id]);
      }
      await q.query(
        'update orders set brand=coalesce($2,brand),model=coalesce($3,model),year=coalesce($4,year) where id=$1',
        [orderId,v.brand??null,v.model??null,v.year??null]);
      await this.orders.event(q,orderId,user.id,'vehicle_fixed',v);
    });
    return this.clientCard(user,orderId);
  }

  /** «Не брать заявки этого клиента» — личный чёрный список исполнителя */
  async block(user: AuthUser, orderId: string, on: boolean, reason?: string) {
    // The old implementation let ANY master block a customer's fleet by
    // guessing an order UUID. Only an actually assigned worker has that right.
    const o = await this.mine(user, orderId);
    if (on) await this.db.query(`insert into performer_blocks(performer_id, client_id, reason) values ($1,$2,$3) on conflict do nothing`, [user.id, o.client_id, reason ?? null]);
    else await this.db.query('delete from performer_blocks where performer_id=$1 and client_id=$2', [user.id, o.client_id]);
    return { blocked: on };
  }

  async blacklist(user: AuthUser) {
    return this.db.query(
      `select b.client_id, b.reason, b.created_at, u.name, u.company_name from performer_blocks b join users u on u.id=b.client_id
        where b.performer_id=$1 order by b.created_at desc`, [user.id]);
  }

  async unblock(user: AuthUser, clientId: string) {
    await this.db.query('delete from performer_blocks where performer_id=$1 and client_id=$2', [user.id, clientId]);
    return { ok: true };
  }
}
