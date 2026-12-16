import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, notFound } from '../http/router.ts';
import type { OrdersService } from './orders.ts';
import type { SettingsService } from './settings.ts';
import type { OffersService } from './offers.ts';
import {plannedCheckoutBlockers} from '../domain/plannedCheckoutReadiness.ts';
import {checkoutDraftFingerprint,checkoutDraftExpiry} from '../domain/plannedCheckoutDraft.ts';
import { plannedEstimate, type PlannedEstimateSite, type PlannedEstimateSnapshot } from '../domain/plannedEstimate.ts';
import {offerLimits} from '../domain/offers.ts';
import {cappedPct} from '../domain/money.ts';
import {bufferedVisit,visitPrice,type PlannedBuffers} from '../domain/plannedVisitPrice.ts';

type Span={startsAt:string;endsAt:string};
type Row={
  id:string;client_id:string;performer_id:string;order_id:string|null;planned_intent_id:string|null;
  starts_at:Date|string;ends_at:Date|string;
  requested_starts_at:Date|string|null;requested_ends_at:Date|string|null;
  agreement_version:number;status:string;request_key:string|null;
  selected_by:string|null;decided_by:string|null;
  move_state:'proposed'|'selected'|null;
  move_starts_at:Date|string|null;move_ends_at:Date|string|null;
  move_actor_id:string|null;
};
type Actor={id:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function identifier(id:string){
  if(typeof id!=='string'||!uuid.test(id))throw bad('bad_reservation_id','Неверный идентификатор');
}
function instant(value:string){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value))
    throw bad('bad_reservation_time','Укажите точное время UTC');
  const d=new Date(value);
  if(!Number.isFinite(d.getTime())||d.toISOString()!==(value.length===20?value.slice(0,-1)+'.000Z':value))
    throw bad('bad_reservation_time','Укажите существующую дату и время');
  return d;
}
function span(input:Span){
  const start=instant(input.startsAt),end=instant(input.endsAt);
  if(end<=start||end.getTime()-start.getTime()>48*3600_000)
    throw bad('bad_reservation_time','Интервал должен быть положительным и не более 48 часов');
  return [start,end] as const;
}
function version(value:number){
  if(!Number.isSafeInteger(value)||value<1)throw bad('bad_reservation_version','Обновите запись');
}
function same(a:Date|string|null,b:Date){return a!==null&&new Date(a).getTime()===b.getTime();}

/**
 * Internal negotiation core: no order assignment, no financial
 * changes. Operates exclusively on managed, unlinked negotiation rows.
 * Future planned-order integration must authorize the real order/vehicle
 * and bind its ID before exposing these operations.
 */
export class ReservationAgreement {
  constructor(private db:Db,private orders:Pick<OrdersService,'busyWith'>,private now:()=>Date){}
  private future(start:Date){
    if(start<=this.now())throw conflict('reservation_expired','Время записи уже наступило');
  }
  private async lockProfile(q:Queryable,id:string){
    const p=await q.one<{kind:string}>('select kind from performer_profiles where user_id=$1 for update',[id]);
    if(!p||!['master','tow'].includes(p.kind))throw forbidden('Нет действующего профиля выездного исполнителя');
    return p;
  }
  private async parties(q:Queryable,clientId:string,performerId:string){
    // The profile lock is also taken by immediate accept/choose. Read
    // current roles and active status, not stale role claims from a token.
    const c=await q.one("select 1 from users where id=$1 and status='active' and deleted_at is null and 'client'=any(roles) and owner_id is null and not ('driver'=any(roles)) for share",[clientId]);
    const p=await q.one("select 1 from users where id=$1 and status='active' and deleted_at is null and (('master'=any(roles)) or ('tow'=any(roles))) for share",[performerId]);
    if(!c||!p||clientId===performerId)throw forbidden('Участники записи недоступны');
    const blocked=await q.one(`select 1 from performer_blocks where client_id=$1 and performer_id=$2
      union all select 1 from client_prefs where client_id=$1 and performer_id=$2 and pref='hide' limit 1`,[clientId,performerId]);
    if(blocked)throw forbidden('Исполнитель недоступен для этой записи');
  }
  private async event(q:Queryable,row:Row,actor:string,type:string,before:string|null,details:unknown={}){
    const event=await q.one<{id:string}>(`insert into performer_time_reservation_events
      (reservation_id,actor_id,event_type,before_status,after_status,details)
      values($1,$2,$3,$4,$5,$6::jsonb) returning id::text as id`,[row.id,actor,type,before,row.status,JSON.stringify(details)]);
    if(!event)throw new Error('Reservation event was not persisted');
    // Only the other participant needs a notification. Retries that return
    // the existing version never enqueue another event.
    const recipient=actor===row.client_id?row.performer_id:row.client_id;
    await q.query(`insert into performer_reservation_alerts(event_id,reservation_id,user_id,agreement_version)
      values($1::bigint,$2,$3,$4)`,[event.id,row.id,recipient,row.agreement_version]);
  }
  private async locked<T>(id:string,actor:Actor,side:'client'|'performer'|'either',work:(q:Queryable,row:Row)=>Promise<T>,linkedOnly=false,includeBooked=false):Promise<T>{
    identifier(id);identifier(actor.id);
    return this.db.tx(async q=>{
      const pre=await q.one<Row>('select * from performer_time_reservations where id=$1',[id]);
      if(!pre||pre.agreement_version===0||(!includeBooked&&pre.order_id!==null)||(linkedOnly&&!pre.planned_intent_id))throw notFound('Запись не найдена');
      if((side==='client'&&actor.id!==pre.client_id)||(side==='performer'&&actor.id!==pre.performer_id)||
        (side==='either'&&actor.id!==pre.client_id&&actor.id!==pre.performer_id))throw forbidden();
      await this.lockProfile(q,pre.performer_id);
      const row=await q.one<Row>('select * from performer_time_reservations where id=$1 for update',[id]);
      if(!row||(!includeBooked&&row.order_id!==null)||row.agreement_version===0||row.performer_id!==pre.performer_id||row.client_id!==pre.client_id||(linkedOnly&&row.planned_intent_id!==pre.planned_intent_id))
        throw conflict('reservation_changed','Обновите запись');
      return work(q,row);
    });
  }
  private changed(row:Row,expected:number){
    if(row.agreement_version!==expected)throw conflict('reservation_changed','Время или статус изменились — обновите запись');
  }
  /** Recheck a permitted intent under current vehicle and user locks.
   * This is not final financial consent. Only a matching mobile profile
   * may negotiate. The original requested interval is immutable.
   */
  private async intentFor(q:Queryable,intentId:string,ownerId:string,performerId:string,write=false){
    const i=await q.one<{id:string;owner_id:string;created_by:string;vehicle_id:string;service:string;
      starts_at:Date|string;ends_at:Date|string;status:string;decided_by:string|null}>(
      'select * from planned_order_intents where id=$1 and owner_id=$2'+(write?' for update':' for share'),[intentId,ownerId]);
    if(!i)throw notFound('Обращение не найдено');
    if(i.status!=='owner_allowed'||i.decided_by!==ownerId)
      throw conflict('planned_permission_required','Сначала согласуйте обращение с владельцем');
    const v=await q.one<{owner_id:string;driver_id:string|null}>(
      'select owner_id,driver_id from vehicles where id=$1 for share',[i.vehicle_id]);
    if(!v||v.owner_id!==ownerId)throw forbidden('Машина больше не принадлежит владельцу');
    const owner=await q.one<{fleet:any}>("select fleet from users where id=$1 and status='active' and deleted_at is null and owner_id is null and 'client'=any(roles) and not ('driver'=any(roles)) for share",[ownerId]);
    if(!owner)throw forbidden();
    if(i.created_by!==ownerId){
      const driver=await q.one("select 1 from users where id=$1 and owner_id=$2 and status='active' and deleted_at is null and 'driver'=any(roles) for share",[i.created_by,ownerId]);
      if(!driver||v.driver_id!==i.created_by||owner.fleet?.allow?.[i.service==='tow'?'tow':'repair']===false)
        throw forbidden('Права водителя или разрешённые работы изменились');
    }
    const p=await q.one(`select 1 from performer_profiles p join users u on u.id=p.user_id
      where p.user_id=$1 and u.status='active' and u.deleted_at is null
      and p.kind=$2 and p.kind=any(u.roles)
      and ($2='tow' or $3=any(p.specialties))`,
      [performerId,i.service==='tow'?'tow':'master',i.service]);
    if(!p)throw forbidden('Исполнитель не подходит для этой услуги');
    return i;
  }
  /** Pilot suggestions are limited to previously used or favorited performers.
   * This is relationship/specialty matching, not location or capacity evidence. */
  async knownCandidates(actor:Actor,intentId:string){
    identifier(actor.id);identifier(intentId);
    const rows=await this.db.query<{id:string;name:string|null;kind:'master'|'tow';favorite:boolean}>(`
      with eligible_intent as (
        select i.* from planned_order_intents i
        join vehicles v on v.id=i.vehicle_id and v.owner_id=i.owner_id
        join users o on o.id=i.owner_id and o.status='active' and o.deleted_at is null
          and o.owner_id is null and 'client'=any(o.roles) and not ('driver'=any(o.roles))
        where i.id=$2 and i.owner_id=$1 and i.status='owner_allowed' and i.decided_by=$1
          and i.starts_at>$3
          and not exists(select 1 from performer_time_reservations r where r.planned_intent_id=i.id)
          and (i.created_by=o.id or (v.driver_id=i.created_by
            and coalesce(o.fleet->'allow'->>(case when i.service='tow' then 'tow' else 'repair' end),'true')<>'false'
            and exists(select 1 from users d where d.id=i.created_by and d.owner_id=o.id
              and d.status='active' and d.deleted_at is null and 'driver'=any(d.roles))))
      )
      select u.id,u.name,p.kind,coalesce(cp.pref='fav',false) as favorite
      from eligible_intent i join performer_profiles p on p.kind=(case when i.service='tow' then 'tow' else 'master' end)
        and (p.kind='tow' or i.service=any(p.specialties))
      join users u on u.id=p.user_id and u.status='active' and u.deleted_at is null and p.kind=any(u.roles)
      left join client_prefs cp on cp.client_id=i.owner_id and cp.performer_id=u.id
      where u.id<>i.owner_id and coalesce(cp.pref,'')<>'hide'
        and not exists(select 1 from performer_blocks b where b.client_id=i.owner_id and b.performer_id=u.id)
        and (cp.pref='fav' or exists(select 1 from orders x where x.client_id=i.owner_id and x.performer_id=u.id and x.status='completed'))
      order by favorite desc,u.id limit 31`,[actor.id,intentId,this.now()]);
    return {kind:'planned_known_candidates' as const,intentId,items:rows.slice(0,30),truncated:rows.length>30,availabilityVerified:false};
  }
  async requestForIntent(actor:Actor,intentId:string,performerId:string,key:string,knownOnly=false){
    identifier(actor.id);identifier(intentId);identifier(performerId);
    if(typeof key!=='string'||! /^[A-Za-z0-9_-]{16,100}$/.test(key))
      throw bad('bad_reservation_key','Нужен ключ повторного запроса');
    return this.db.tx(async q=>{
      await this.lockProfile(q,performerId);
      await this.parties(q,actor.id,performerId);
      // Serialize even different performer choices for the same intent.
      const i=await this.intentFor(q,intentId,actor.id,performerId,true);
      const old=await q.one<Row>('select * from performer_time_reservations where planned_intent_id=$1',[intentId]);
      if(old){
        if(old.client_id!==actor.id||old.performer_id!==performerId||old.request_key!==key)
          throw conflict('planned_reservation_exists','Для этого обращения уже создано предложение времени');
        return old;
      }
      if(knownOnly){
        const known=await q.one(`select 1 where exists(select 1 from client_prefs where client_id=$1 and performer_id=$2 and pref='fav')
          or exists(select 1 from orders where client_id=$1 and performer_id=$2 and status='completed')`,[actor.id,performerId]);
        if(!known)throw forbidden('Выберите специалиста из ранее знакомых или избранных');
      }
      const start=new Date(i.starts_at),end=new Date(i.ends_at);
      this.future(start);
      return this.insertProposal(q,actor.id,performerId,start,end,key,intentId);
    });
  }
  private async insertProposal(q:Queryable,clientId:string,performerId:string,start:Date,end:Date,key:string,intentId:string|null){
    const matches=(r:Row)=>r.agreement_version>0&&r.order_id===null&&r.planned_intent_id===intentId&&r.performer_id===performerId&&same(r.requested_starts_at,start)&&same(r.requested_ends_at,end);
    const row=await q.one<Row>(`insert into performer_time_reservations
      (performer_id,client_id,starts_at,ends_at,requested_starts_at,requested_ends_at,request_key,agreement_version,planned_intent_id)
      values($1,$2,$3,$4,$3,$4,$5,1,$6)
      on conflict (client_id,request_key) where request_key is not null do nothing returning *`,
      [performerId,clientId,start,end,key,intentId]);
    if(!row){
      const existing=await q.one<Row>('select * from performer_time_reservations where client_id=$1 and request_key=$2',[clientId,key]);
      if(!existing||!matches(existing))throw conflict('reservation_key_reused','Ключ уже использован для другой записи');
      return existing;
    }
    await this.event(q,row,clientId,'requested',null,{startsAt:start,endsAt:end});
    return row;
  }
  async request(actor:Actor,performerId:string,input:Span,key:string){
    identifier(actor.id);identifier(performerId);
    if(typeof key!=='string'||! /^[A-Za-z0-9_-]{16,100}$/.test(key))
      throw bad('bad_reservation_key','Нужен ключ повторного запроса');
    const [start,end]=span(input);
    return this.db.tx(async q=>{
      await this.lockProfile(q,performerId);
      await this.parties(q,actor.id,performerId);
      const old=await q.one<Row>('select * from performer_time_reservations where client_id=$1 and request_key=$2',[actor.id,key]);
      const matches=(r:Row)=>r.agreement_version>0&&r.order_id===null&&r.planned_intent_id===null&&r.performer_id===performerId&&same(r.requested_starts_at,start)&&same(r.requested_ends_at,end);
      if(old){
        if(!matches(old))throw conflict('reservation_key_reused','Ключ уже использован для другой записи');
        return old;
      }
      this.future(start);
      return this.insertProposal(q,actor.id,performerId,start,end,key,null);
    });
  }
  // Master's explicit acceptance of the offered interval or counteroffer.
  // A changed interval advances the version, invalidating the client's stale UI.
  async select(actor:Actor,id:string,expected:number,input:Span,linkedOnly=false){
    version(expected);const [start,end]=span(input);
    return this.locked(id,actor,'performer',async(q,row)=>{
      await this.parties(q,row.client_id,row.performer_id);
      if(row.planned_intent_id)await this.intentFor(q,row.planned_intent_id,row.client_id,row.performer_id);
      if(row.status==='selected'&&row.agreement_version===expected+1&&same(row.starts_at,start)&&same(row.ends_at,end))return row;
      this.changed(row,expected);
      if(!['proposed','selected'].includes(row.status))throw conflict('reservation_state','Запись уже изменилась');
      this.future(new Date(row.starts_at));
      this.future(start);
      // A linked advance offer is not a reservation. Reject a known collision
      // while holding the same profile lock as the real reservation writer.
      // An active job now does not tell us when a future job can start.
      if(row.planned_intent_id&&await this.plannedOverlap(q,row,{startsAt:start,endsAt:end}))
        throw conflict('reservation_overlap','Это время пересекается с подтверждённой записью. Выберите другой интервал.');
      const next=(await q.one<Row>(`update performer_time_reservations set status='selected',
        starts_at=$2,ends_at=$3,selected_by=$4,selected_at=$5,updated_at=$5,
        agreement_version=agreement_version+1 where id=$1 returning *`,[id,start,end,actor.id,this.now()]))!;
      await this.event(q,next,actor.id,'performer_selected',row.status,{startsAt:start,endsAt:end});
      return next;
    },linkedOnly);
  }
  /** Preliminary tariff acknowledgment only. It never authorizes a payment,
   * confirms capacity, creates an order or substitutes for current offers.
   * Recompute using the exact selected time and the current tariff on every
   * acknowledgment; future checkout must independently recheck all terms.
   */
  private async estimateContext(q:Queryable,row:Row,expected:number,site:PlannedEstimateSite,settings:Pick<SettingsService,'all'>){
    this.changed(row,expected);
    if(!row.planned_intent_id||row.status!=='selected'||row.selected_by!==row.performer_id)
      throw conflict('planned_estimate_unavailable','Сначала мастер должен предложить время планового выезда');
    this.future(new Date(row.starts_at));
    await this.parties(q,row.client_id,row.performer_id);
    const intent=await this.intentFor(q,row.planned_intent_id,row.client_id,row.performer_id);
    const fee=await q.one<{fee_pct_override:string|null}>('select fee_pct_override from users where id=$1 for share',[row.client_id]);
    const all=await settings.all();
    return plannedEstimate(all,intent.service,new Date(row.starts_at),site,fee?.fee_pct_override==null?null:Number(fee.fee_pct_override));
  }
  async quotePlanned(actor:Actor,id:string,expected:number,site:PlannedEstimateSite,settings:Pick<SettingsService,'all'>){
    version(expected);
    return this.locked(id,actor,'client',async(q,row)=>{
      const snapshot=await this.estimateContext(q,row,expected,site,settings);
      // Same revision and identical canonical snapshot share one estimate.
      // The reservation row is locked by locked(), including concurrent requests.
      const existing=await q.one<{id:string;snapshot:PlannedEstimateSnapshot;reservation_version:number}>(
        'select id,snapshot,reservation_version from planned_reservation_estimates where reservation_id=$1 and reservation_version=$2 and owner_id=$3 and snapshot=$4::jsonb order by created_at,id limit 1',
        [row.id,expected,actor.id,JSON.stringify(snapshot)]);
      if(existing)return existing;
      const quote=await q.one<{id:string;snapshot:PlannedEstimateSnapshot;reservation_version:number}>(
        `insert into planned_reservation_estimates(reservation_id,reservation_version,owner_id,snapshot)
          values($1,$2,$3,$4::jsonb) returning id,snapshot,reservation_version`,
        [row.id,expected,actor.id,JSON.stringify(snapshot)]);
      if(!quote)throw new Error('Estimate snapshot missing');
      return quote;
    });
  }
  async acknowledgePlannedEstimate(actor:Actor,id:string,expected:number,quoteId:string,settings:Pick<SettingsService,'all'>){
    version(expected);identifier(quoteId);
    return this.locked(id,actor,'client',async(q,row)=>{
      const quote=await q.one<{id:string;snapshot:PlannedEstimateSnapshot;acknowledged_at:Date|null}>(
        'select id,snapshot,acknowledged_at from planned_reservation_estimates where id=$1 and reservation_id=$2 and reservation_version=$3 and owner_id=$4 for update',
        [quoteId,row.id,expected,actor.id]);
      if(!quote)throw notFound('Расчёт не найден');
      const current=await this.estimateContext(q,row,expected,quote.snapshot.site,settings);
      // JSONB key order is not stable. Compare structurally in PostgreSQL.
      const same=await q.one<{same:boolean}>('select $1::jsonb=$2::jsonb as same',[JSON.stringify(current),JSON.stringify(quote.snapshot)]);
      if(!same?.same)throw conflict('planned_estimate_changed','Тариф изменился — проверьте новый расчёт');
      if(!quote.acknowledged_at){
        await q.query('update planned_reservation_estimates set acknowledged_at=$2 where id=$1',[quoteId,this.now()]);
      }
      return {id:quoteId,snapshot:current,acknowledged:true,financialConsent:false,orderCreated:false};
    });
  }
  private async plannedOverlap(q:Queryable,row:Row,interval:{startsAt:Date|string;endsAt:Date|string}){
    return !!(await q.one(`select 1 from performer_time_reservations
      where performer_id=$1 and status='confirmed' and id<>$2
        and reserved_span && tstzrange($3::timestamptz,$4::timestamptz,'[)') limit 1`,
      [row.performer_id,row.id,interval.startsAt,interval.endsAt]));
  }
  /** Check only known platform commitments. No available/guaranteed slot is inferred. */
  private async plannedCapacity(q:Queryable,row:Row,interval:{startsAt:Date|string;endsAt:Date|string}={startsAt:row.starts_at,endsAt:row.ends_at}){
    const overlap=await this.plannedOverlap(q,row,interval);
    const activeJob=await this.orders.busyWith(q,row.performer_id,null);
    return {overlap,activeJob,availabilityVerified:false,slotReserved:false};
  }
  /** Read just the exact selected interval; do not expose the conflicting order. */
  async inspectPlannedTime(actor:Actor,id:string,expected:number){
    version(expected);
    return this.locked(id,actor,'either',async(q,row)=>{
      await this.parties(q,row.client_id,row.performer_id);
      await this.intentFor(q,row.planned_intent_id!,row.client_id,row.performer_id);
      this.changed(row,expected);
      if(row.status!=='selected'||row.selected_by!==row.performer_id)throw conflict('reservation_state','Мастер ещё не согласовал время');
      this.future(new Date(row.starts_at));
      return {kind:'planned_time_check' as const,reservationId:row.id,version:row.agreement_version,
        startsAt:new Date(row.starts_at).toISOString(),endsAt:new Date(row.ends_at).toISOString(),
        checkedAt:this.now().toISOString(),...await this.plannedCapacity(q,row)};
    },true);
  }
  private async sharedEstimate(q:Queryable,row:Row,expected:number,quoteId:string,settings:Pick<SettingsService,'all'>){
    const quote=await q.one<{snapshot:PlannedEstimateSnapshot;acknowledged_at:Date|null}>(
      'select snapshot,acknowledged_at from planned_reservation_estimates where id=$1 and reservation_id=$2 and reservation_version=$3 and owner_id=$4 for share',
      [quoteId,row.id,expected,row.client_id]);
    if(!quote)throw notFound('Расчёт не найден');
    if(!quote.acknowledged_at)throw conflict('planned_estimate_unacknowledged','Сначала ознакомьтесь с расчётом');
    const current=await this.estimateContext(q,row,expected,quote.snapshot.site,settings);
    const same=await q.one<{same:boolean}>('select $1::jsonb=$2::jsonb as same',[JSON.stringify(current),JSON.stringify(quote.snapshot)]);
    if(!same?.same)throw conflict('planned_estimate_changed','Тариф изменился — проверьте новый расчёт');
    return current;
  }
  private async scopeView(q:Queryable,row:Row,scope:{id:string;estimate_id:string;description:string;decision:string},snapshot:PlannedEstimateSnapshot){
    return {kind:'planned_scope' as const,reservationId:row.id,version:row.agreement_version,scopeId:scope.id,
      quoteId:scope.estimate_id,description:scope.description,decision:scope.decision,snapshot,
      capacity:await this.plannedCapacity(q,row),financialConsent:false,bookingConfirmed:false,orderCreated:false};
  }
  async sharePlannedScope(actor:Actor,id:string,expected:number,quoteId:string,description:string,settings:Pick<SettingsService,'all'>){
    version(expected);identifier(quoteId);
    if(typeof description!=='string'||description.trim().length<5||description.trim().length>1000)
      throw bad('bad_planned_description','Опишите работы от 5 до 1000 символов');
    const text=description.trim();
    return this.locked(id,actor,'client',async(q,row)=>{
      const snapshot=await this.sharedEstimate(q,row,expected,quoteId,settings);
      const old=await q.one<{id:string;estimate_id:string;description:string;decision:string}>(
        'select id,estimate_id,description,decision from planned_visit_scopes where reservation_id=$1 and reservation_version=$2',[id,expected]);
      if(old){
        if(old.estimate_id!==quoteId||old.description!==text)
          throw conflict('planned_scope_exists','Условия уже отправлены. Запросите новую версию времени для их изменения');
        return this.scopeView(q,row,old,snapshot);
      }
      const next=await q.one<{id:string;estimate_id:string;description:string;decision:string}>(
        'insert into planned_visit_scopes(reservation_id,reservation_version,estimate_id,description) values($1,$2,$3,$4) returning id,estimate_id,description,decision',
        [id,expected,quoteId,text]);
      if(!next)throw Error('Planned scope was not persisted');
      // Audit and outbox contain only opaque IDs, not the address or task.
      await this.event(q,row,actor.id,'planned_scope_shared',row.status,{scopeId:next.id,version:expected});
      return this.scopeView(q,row,next,snapshot);
    },true);
  }
  async readPlannedScope(actor:Actor,id:string,expected:number,settings:Pick<SettingsService,'all'>){
    version(expected);
    return this.locked(id,actor,'either',async(q,row)=>{
      this.changed(row,expected);
      if(!row.planned_intent_id||row.status!=='selected')throw conflict('planned_scope_unavailable','Условия доступны только для актуального предложения');
      await this.parties(q,row.client_id,row.performer_id);
      await this.intentFor(q,row.planned_intent_id,row.client_id,row.performer_id);
      this.future(new Date(row.starts_at));
      const scope=await q.one<{id:string;estimate_id:string;description:string;decision:string}>(
        'select id,estimate_id,description,decision from planned_visit_scopes where reservation_id=$1 and reservation_version=$2',[id,expected]);
      if(!scope)return {kind:'planned_scope_empty' as const,reservationId:id,version:expected};
      const snapshot=await this.sharedEstimate(q,row,expected,scope.estimate_id,settings);
      return this.scopeView(q,row,scope,snapshot);
    },true);
  }
  async decidePlannedScope(actor:Actor,id:string,expected:number,scopeId:string,accept:boolean,settings:Pick<SettingsService,'all'>){
    version(expected);identifier(scopeId);
    if(typeof accept!=='boolean')throw bad('bad_planned_decision','Укажите решение');
    return this.locked(id,actor,'performer',async(q,row)=>{
      this.changed(row,expected);
      const scope=await q.one<{id:string;estimate_id:string;description:string;decision:string}>(
        'select id,estimate_id,description,decision from planned_visit_scopes where id=$1 and reservation_id=$2 and reservation_version=$3 for update',
        [scopeId,id,expected]);
      if(!scope)throw notFound('Условия выезда не найдены');
      const snapshot=await this.sharedEstimate(q,row,expected,scope.estimate_id,settings);
      const decision=accept?'accepted':'declined';
      if(scope.decision===decision)return this.scopeView(q,row,scope,snapshot);
      if(scope.decision!=='pending')throw conflict('planned_scope_decided','Решение уже сохранено. Нужна новая версия предложения');
      if(accept){
        const capacity=await this.plannedCapacity(q,row);
        if(capacity.overlap||capacity.activeJob)
          throw conflict('planned_capacity_conflict','Есть подтверждённое пересечение или незавершённый выезд. Предложите другое время после проверки');
      }
      await q.query('update planned_visit_scopes set decision=$2,decided_at=$3,decided_by=$4 where id=$1',
        [scope.id,decision,this.now(),actor.id]);
      await this.event(q,row,actor.id,accept?'planned_scope_accepted':'planned_scope_declined',row.status,{scopeId:scope.id,version:expected});
      return this.scopeView(q,row,{...scope,decision},snapshot);
    },true);
  }
  private async priceContext(q:Queryable,row:Row,expected:number,settings:Pick<SettingsService,'all'>){
    this.changed(row,expected);
    const scope=await q.one<{id:string;estimate_id:string;decided_by:string;description:string}>(
      "select id,estimate_id,decided_by,description from planned_visit_scopes where reservation_id=$1 and reservation_version=$2 and decision='accepted'",[row.id,expected]);
    if(!scope||scope.decided_by!==row.performer_id)throw conflict('planned_scope_required','Сначала согласуйте условия с мастером');
    const all=await settings.all();
    const snapshot=await this.sharedEstimate(q,row,expected,scope.estimate_id,{all:async()=>all});
    const p=await q.one<{hour_price:number|null;prep_minutes:number}>(
      'select hour_price,prep_minutes from performer_profiles where user_id=$1',[row.performer_id]);
    if(!p||!Number.isSafeInteger(p.prep_minutes)||p.prep_minutes<0)throw conflict('planned_profile_changed','Проверьте профиль исполнителя');
    const limits=offerLimits(snapshot.tariff.callOut,all.dispatch.offerFloor,all.dispatch.offerCeil);
    const hour=snapshot.service==='tow'?null:p.hour_price??snapshot.tariff.hour;
    return {scope,snapshot,limits,hour,minPrep:p.prep_minutes};
  }
  private priceProposal(row:Row,ctx:Awaited<ReturnType<ReservationAgreement['priceContext']>>,callOut:number,buffers:PlannedBuffers){
    try{
      const interval=bufferedVisit(new Date(row.starts_at).toISOString(),new Date(row.ends_at).toISOString(),buffers,ctx.minPrep,this.now().getTime());
      const amount=visitPrice(callOut,ctx.hour,cappedPct(callOut,ctx.snapshot.feePct),ctx.limits);
      return {interval,amount,limits:ctx.limits,feePct:ctx.snapshot.feePct,minPrep:ctx.minPrep,currency:'RUB',unit:'kopecks',
        service:ctx.snapshot.service,scopeId:ctx.scope.id,quoteId:ctx.scope.estimate_id,
        workIncluded:false,partsIncluded:false};
    }catch(e){if(e instanceof RangeError)throw bad('planned_price_invalid',e.message);throw e;}
  }
  private async priceView(q:Queryable,row:Row,ctx:Awaited<ReturnType<ReservationAgreement['priceContext']>>,stored:{id:string;proposal:any;proposed_by:string;reviewed_by:string|null}){
    if(stored.proposed_by!==row.performer_id||stored.reviewed_by!==null&&stored.reviewed_by!==row.client_id)
      throw conflict('planned_price_changed','Согласование цены недействительно');
    const current=this.priceProposal(row,ctx,stored.proposal.amount.callOut,stored.proposal.interval);
    const same=await q.one<{same:boolean}>('select $1::jsonb=$2::jsonb as same',[JSON.stringify(current),JSON.stringify(stored.proposal)]);
    if(!same?.same)throw conflict('planned_price_changed','Цена или условия изменились. Требуется новая версия');
    return {kind:'planned_price' as const,reservationId:row.id,version:row.agreement_version,priceId:stored.id,
      proposal:current,reviewed:stored.reviewed_by===row.client_id,capacity:await this.plannedCapacity(q,row,current.interval),
      bookingConfirmed:false,orderCreated:false,financialConsent:false};
  }
  async readPlannedPrice(actor:Actor,id:string,expected:number,settings:Pick<SettingsService,'all'>){
    version(expected);
    return this.locked(id,actor,'either',async(q,row)=>{
      const ctx=await this.priceContext(q,row,expected,settings);
      const stored=await q.one<{id:string;proposal:any;proposed_by:string;reviewed_by:string|null}>(
        'select id,proposal,proposed_by,reviewed_by from planned_visit_scope_prices where scope_id=$1',[ctx.scope.id]);
      if(!stored)return {kind:'planned_price_empty' as const,reservationId:id,version:expected,
        scopeId:ctx.scope.id,limits:ctx.limits,hour:ctx.hour,minPrep:ctx.minPrep};
      return this.priceView(q,row,ctx,stored);
    },true);
  }
  async proposePlannedPrice(actor:Actor,id:string,expected:number,scopeId:string,callOut:number,buffers:PlannedBuffers,settings:Pick<SettingsService,'all'>){
    version(expected);identifier(scopeId);
    return this.locked(id,actor,'performer',async(q,row)=>{
      const ctx=await this.priceContext(q,row,expected,settings);
      if(ctx.scope.id!==scopeId)throw conflict('planned_scope_changed','Обновите условия');
      const proposal=this.priceProposal(row,ctx,callOut,buffers);
      const old=await q.one<{id:string;proposal:any;proposed_by:string;reviewed_by:string|null;identical:boolean}>(
        'select id,proposal,proposed_by,reviewed_by,proposal=$2::jsonb as identical from planned_visit_scope_prices where scope_id=$1',[scopeId,JSON.stringify(proposal)]);
      if(old){
        if(!old.identical)throw conflict('planned_price_exists','Цена уже предложена. Для изменения нужна новая версия времени');
        return this.priceView(q,row,ctx,old);
      }
      const capacity=await this.plannedCapacity(q,row,proposal.interval);
      if(capacity.overlap||capacity.activeJob)throw conflict('planned_capacity_conflict','Интервал с буферами пересекается с известными обязательствами');
      const stored=await q.one<{id:string;proposal:any;proposed_by:string;reviewed_by:string|null}>(
        'insert into planned_visit_scope_prices(scope_id,proposal,proposed_by) values($1,$2::jsonb,$3) returning id,proposal,proposed_by,reviewed_by',
        [scopeId,JSON.stringify(proposal),actor.id]);
      if(!stored)throw Error('Planned price not persisted');
      await this.event(q,row,actor.id,'planned_price_proposed',row.status,{priceId:stored.id,version:expected});
      return this.priceView(q,row,ctx,stored);
    },true);
  }
  async reviewPlannedPrice(actor:Actor,id:string,expected:number,priceId:string,settings:Pick<SettingsService,'all'>){
    version(expected);identifier(priceId);
    return this.locked(id,actor,'client',async(q,row)=>{
      const ctx=await this.priceContext(q,row,expected,settings);
      const stored=await q.one<{id:string;proposal:any;proposed_by:string;reviewed_by:string|null}>(
        'select id,proposal,proposed_by,reviewed_by from planned_visit_scope_prices where id=$1 and scope_id=$2 for update',[priceId,ctx.scope.id]);
      if(!stored)throw notFound('Предложение цены не найдено');
      const view=await this.priceView(q,row,ctx,stored);
      if(view.reviewed)return view;
      if(view.capacity.overlap||view.capacity.activeJob)throw conflict('planned_capacity_conflict','Интервал с буферами пересекается с известными обязательствами');
      await q.query('update planned_visit_scope_prices set reviewed_by=$2,reviewed_at=$3 where id=$1',[priceId,actor.id,this.now()]);
      await this.event(q,row,actor.id,'planned_price_reviewed',row.status,{priceId,version:expected});
      return {...view,reviewed:true};
    },true);
  }
  /** Owner-only read-only checkpoint; never authorizes or reserves anything.
   * Recheck exact price and scope, live ACL, buffered capacity, published
   * terms and driver approval rules on the same connection. */
  async plannedCheckoutReadiness(actor:Actor,id:string,expected:number,priceId:string,
    settings:Pick<SettingsService,'plannedCheckoutSnapshot'>,
    offers:Pick<OffersService,'plannedCheckoutTerms'>,orders:Pick<OrdersService,'fleetGate'>){
    version(expected);identifier(priceId);
    return this.locked(id,actor,'client',async(q,row)=>{
      const all=await settings.plannedCheckoutSnapshot(q);
      const ctx=await this.priceContext(q,row,expected,{all:async()=>all});
      const stored=await q.one<{id:string;proposal:any;proposed_by:string;reviewed_by:string|null}>(
        'select id,proposal,proposed_by,reviewed_by from planned_visit_scope_prices where id=$1 and scope_id=$2 for share',[priceId,ctx.scope.id]);
      if(!stored)throw notFound('Предложение цены не найдено');
      const view=await this.priceView(q,row,ctx,stored);
      const intent=await this.intentFor(q,row.planned_intent_id!,row.client_id,row.performer_id);
      const driverOrigin=intent.created_by!==row.client_id;
      // Existing fleet policy measures the call-out amount, not the unknown
      // full repair cost. The owner review of price is not financial approval.
      const approvalReason=driverOrigin?await orders.fleetGate({id:intent.created_by,owner_id:row.client_id},intent.service,view.proposal.amount.callOut,q):null;
      const terms=await offers.plannedCheckoutTerms(q,row.client_id,row.performer_id,this.now());
      const blockers=plannedCheckoutBlockers({reviewed:view.reviewed,capacity:view.capacity,terms});
      return {kind:'planned_checkout_readiness' as const,reservationId:id,version:expected,priceId,
        blockers,driverOrigin,approvalReason,checkedAt:this.now().toISOString(),
        canCreateOrder:false,bookingConfirmed:false,orderCreated:false,financialConsent:false,livePaymentReady:false};
    },true);
  }
  private async currentPlannedCheckout(q:Queryable,row:Row,expected:number,priceId:string,
    settings:Pick<SettingsService,'plannedCheckoutSnapshot'>,
    offers:Pick<OffersService,'plannedCheckoutTerms'|'current'>,orders:Pick<OrdersService,'fleetGate'>){
    await this.parties(q,row.client_id,row.performer_id);
    const all=await settings.plannedCheckoutSnapshot(q);
    const ctx=await this.priceContext(q,row,expected,{all:async()=>all});
    const stored=await q.one<{id:string;proposal:any;proposed_by:string;reviewed_by:string|null}>(
      'select id,proposal,proposed_by,reviewed_by from planned_visit_scope_prices where id=$1 and scope_id=$2 for share',[priceId,ctx.scope.id]);
    if(!stored)throw notFound('Предложение цены не найдено');
    const view=await this.priceView(q,row,ctx,stored);
    const intent=await this.intentFor(q,row.planned_intent_id!,row.client_id,row.performer_id);
    const at=this.now();
    const terms=await offers.plannedCheckoutTerms(q,row.client_id,row.performer_id,at);
    if(!view.reviewed||view.capacity.overlap||view.capacity.activeJob||
      !terms.published||!terms.ownerAccepted||!terms.performerAccepted)
      throw conflict('planned_draft_blocked','Согласуйте цену, действующие документы и доступность исполнителя');
    const documents:Record<string,string>={};
    for(const audience of ['client','performer','privacy']){
      const doc=await offers.current(audience,q,at);
      if(!doc||typeof doc.id!=='string')throw conflict('planned_draft_blocked','Действующие документы недоступны');
      documents[audience]=doc.id;
    }
    const driverOrigin=intent.created_by!==row.client_id;
    const approvalReason=driverOrigin?await orders.fleetGate({id:intent.created_by,owner_id:row.client_id},intent.service,view.proposal.amount.callOut,q):null;
    const snapshot={schema:1,reservationId:row.id,version:expected,priceId,ownerId:row.client_id,performerId:row.performer_id,
      intentId:intent.id,vehicleId:intent.vehicle_id,createdBy:intent.created_by,service:intent.service,
      workStartsAt:new Date(row.starts_at).toISOString(),workEndsAt:new Date(row.ends_at).toISOString(),
      proposal:view.proposal,estimate:ctx.snapshot,description:ctx.scope.description,documents,driverOrigin,approvalReason,
      financialConsent:false,bookingConfirmed:false,orderCreated:false,livePaymentReady:false};
    return {snapshot,at,view};
  }

  /** Internal-only immutable preparation. Neither the draft nor its hash
   * is payment consent. Only the isolated sandbox may expose it over HTTP.
   * All evidence is checked under the existing reservation/profile, tariff
   * and offer locks; a future checkout must recheck it again atomically. */
  async preparePlannedCheckoutDraft(actor:Actor,id:string,expected:number,priceId:string,requestKey:string,
    settings:Pick<SettingsService,'plannedCheckoutSnapshot'>,
    offers:Pick<OffersService,'plannedCheckoutTerms'|'current'>,orders:Pick<OrdersService,'fleetGate'>){
    version(expected);identifier(priceId);
    if(this.db.driver!=='pg')throw forbidden('Плановое оформление недоступно');
    if(typeof requestKey!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(requestKey))
      throw bad('bad_planned_key','Нужен ключ повторного запроса');
    return this.locked(id,actor,'client',async(q,row)=>{
      const {snapshot,at,view}=await this.currentPlannedCheckout(q,row,expected,priceId,settings,offers,orders);
      const fingerprint=checkoutDraftFingerprint(snapshot);
      const expiry=checkoutDraftExpiry(at,view.proposal.interval.startsAt);
      type Draft={id:string;reservation_id:string;reservation_version:number;price_id:string;owner_id:string;fingerprint:string;snapshot:unknown;created_at:Date|string;expires_at:Date|string};
      const read=()=>q.one<Draft>('select id,reservation_id,reservation_version,price_id,owner_id,fingerprint,snapshot,created_at,expires_at from planned_checkout_drafts where owner_id=$1 and request_key=$2',[actor.id,requestKey]);
      const receipt=(draft:Draft)=>{
        if(draft.reservation_id!==id||draft.reservation_version!==expected||draft.price_id!==priceId||
          draft.owner_id!==actor.id||draft.fingerprint!==fingerprint||checkoutDraftFingerprint(draft.snapshot)!==fingerprint||new Date(draft.expires_at)<=at)
          throw conflict('planned_draft_changed','Черновик истёк или условия изменились. Подготовьте новый черновик');
        return {kind:'planned_checkout_draft' as const,draftId:draft.id,reservationId:id,version:expected,priceId,
          fingerprint,createdAt:new Date(draft.created_at).toISOString(),expiresAt:new Date(draft.expires_at).toISOString(),
          financialConsent:false,bookingConfirmed:false,orderCreated:false,livePaymentReady:false,canCreateOrder:false};
      };
      const prior=await read();if(prior)return receipt(prior);
      // Bound the number of preparations per reviewed price in the internal
      // pilot. Existing profile/reservation locks serialize the count.
      const count=await q.one<{n:number}>('select count(*)::int as n from planned_checkout_drafts where price_id=$1',[priceId]);
      if(!count||count.n>=20)throw conflict('planned_draft_limit','Требуется новое согласование цены');
      const draft=await q.one<Draft>(`insert into planned_checkout_drafts
        (reservation_id,reservation_version,price_id,owner_id,request_key,snapshot,fingerprint,created_at,expires_at)
        values($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9) on conflict(owner_id,request_key) do nothing
        returning id,reservation_id,reservation_version,price_id,owner_id,fingerprint,snapshot,created_at,expires_at`,
        [id,expected,priceId,actor.id,requestKey,JSON.stringify(snapshot),fingerprint,at,expiry]);
      const result=draft??await read();if(!result)throw Error('Checkout draft not persisted');
      return receipt(result);
    },true);
  }

  /** Read the committed sandbox reservation without replaying confirmation.
   * Keep the original negotiated times and order ID when its lifecycle advances. */
  async readPlannedSandboxBooking(actor:Actor,id:string){
    identifier(id);identifier(actor.id);
    const row=await this.db.one<{id:string;order_id:string|null;status:string|null;work_starts_at:Date|string|null;work_ends_at:Date|string|null}>(
      `select r.id,o.id as order_id,o.status,s.work_starts_at,s.work_ends_at
       from performer_time_reservations r
       join planned_order_intents i on i.id=r.planned_intent_id and i.owner_id=r.client_id
       join vehicles v on v.id=i.vehicle_id and v.owner_id=r.client_id
       join users a on a.id=$2 and a.status='active' and a.deleted_at is null
       left join planned_order_schedules s on s.reservation_id=r.id and s.order_id=r.order_id
         and exists(select 1 from performer_time_reservation_events e
           where e.reservation_id=r.id and e.actor_id=r.client_id and e.event_type='planned_sandbox_confirmed'
             and e.details->>'orderId'=r.order_id::text)
       left join orders o on o.id=s.order_id and o.client_id=r.client_id
         and o.performer_id=r.performer_id and o.vehicle_id=i.vehicle_id and not o.is_sos
       where r.id=$1 and
         ((r.client_id=a.id and a.owner_id is null and 'client'=any(a.roles) and not ('driver'=any(a.roles))) or
          (r.performer_id=a.id and exists(select 1 from performer_profiles p where p.user_id=a.id
            and p.kind in ('master','tow') and p.kind=any(a.roles))))`,[id,actor.id]);
    if(!row)throw notFound('Запись не найдена');
    const booking=row.order_id&&row.status&&row.work_starts_at&&row.work_ends_at?{
      orderId:row.order_id,status:row.status,startsAt:new Date(row.work_starts_at).toISOString(),
      endsAt:new Date(row.work_ends_at).toISOString()}:null;
    return {kind:'sandbox_planned_booking_readback' as const,reservationId:id,booking};
  }

  /** Restore confirmed visits on a later sign-in without reopening negotiations. */
  async listPlannedSandboxBookings(actor:Actor,page:number,side:'owner'|'performer'){
    identifier(actor.id);
    const rows=await this.db.query<{reservation_id:string;order_id:string;status:string;work_starts_at:Date|string;work_ends_at:Date|string}>(`
      select r.id as reservation_id,o.id as order_id,o.status,s.work_starts_at,s.work_ends_at
      from planned_order_schedules s
      join performer_time_reservations r on r.id=s.reservation_id and r.order_id=s.order_id
      join planned_order_intents i on i.id=r.planned_intent_id and i.owner_id=r.client_id
      join vehicles v on v.id=i.vehicle_id and v.owner_id=r.client_id
      join orders o on o.id=s.order_id and o.client_id=r.client_id and o.performer_id=r.performer_id
        and o.vehicle_id=i.vehicle_id and not o.is_sos
      join users a on a.id=$1 and a.status='active' and a.deleted_at is null
      where (($2='owner' and r.client_id=a.id and a.owner_id is null and 'client'=any(a.roles) and not ('driver'=any(a.roles)))
        or ($2='performer' and r.performer_id=a.id and exists(select 1 from performer_profiles p where p.user_id=a.id
          and p.kind in ('master','tow') and p.kind=any(a.roles))))
        and exists(select 1 from performer_time_reservation_events e where e.reservation_id=r.id
          and e.actor_id=r.client_id and e.event_type='planned_sandbox_confirmed' and e.details->>'orderId'=o.id::text)
      order by s.work_starts_at desc,s.order_id desc limit 31 offset $3`,[actor.id,side,(page-1)*30]);
    return {kind:'sandbox_planned_bookings' as const,page,hasMore:rows.length>30,items:rows.slice(0,30).map(row=>({
      reservationId:row.reservation_id,orderId:row.order_id,status:row.status,
      startsAt:new Date(row.work_starts_at).toISOString(),endsAt:new Date(row.work_ends_at).toISOString()
    }))};
  }

  /** Creates a real scheduled row only on the isolated sandbox route.
   * Payment mode is required by the existing DB contract, but no payment
   * object, provider call, offer broadcast or dispatch is created. */
  async confirmPlannedSandbox(actor:Actor,id:string,expected:number,draftId:string,
    settings:Pick<SettingsService,'plannedCheckoutSnapshot'>,
    offers:Pick<OffersService,'plannedCheckoutTerms'|'current'>,orders:Pick<OrdersService,'fleetGate'>){
    version(expected);identifier(draftId);
    if(this.db.driver!=='pg')throw notFound();
    try{
      return await this.locked(id,actor,'client',async(q,row)=>{
        await this.parties(q,row.client_id,row.performer_id);
        await this.intentFor(q,row.planned_intent_id!,row.client_id,row.performer_id);
        const draft=await q.one<{price_id:string;fingerprint:string;snapshot:unknown;expires_at:Date|string}>(
          'select price_id,fingerprint,snapshot,expires_at from planned_checkout_drafts where id=$1 and reservation_id=$2 and reservation_version=$3 and owner_id=$4 for share',
          [draftId,id,expected,actor.id]);
        if(!draft)throw notFound('Подготовленная запись не найдена');
        const result=(x:{id:string;work_starts_at:Date|string;work_ends_at:Date|string})=>({
          kind:'sandbox_planned_booking' as const,orderId:x.id,reservationId:id,version:expected+1,
          startsAt:new Date(x.work_starts_at).toISOString(),endsAt:new Date(x.work_ends_at).toISOString(),
          bookingConfirmed:true,orderCreated:true,sandbox:true,paymentCreated:false,dispatchStarted:false});
        if(row.order_id!==null){
          const saved=await q.one<{id:string;work_starts_at:Date|string;work_ends_at:Date|string}>(`
            select o.id,s.work_starts_at,s.work_ends_at from orders o
            join planned_order_schedules s on s.order_id=o.id and s.reservation_id=$2 and s.price_id=$3
            where o.id=$1 and o.client_id=$4 and o.status='scheduled' and exists(
              select 1 from performer_time_reservation_events e where e.reservation_id=$2 and e.actor_id=$4
                and e.event_type='planned_sandbox_confirmed' and e.details->>'draftId'=$5)`,
            [row.order_id,id,draft.price_id,actor.id,draftId]);
          if(!saved)throw conflict('planned_booking_changed','Запись уже изменилась');
          return result(saved);
        }
        const {snapshot,view,at}=await this.currentPlannedCheckout(q,row,expected,draft.price_id,settings,offers,orders);
        if(row.status!=='selected'||row.selected_by!==row.performer_id||new Date(draft.expires_at)<=at||
          checkoutDraftFingerprint(draft.snapshot)!==draft.fingerprint||checkoutDraftFingerprint(snapshot)!==draft.fingerprint)
          throw conflict('planned_draft_changed','Черновик истёк или условия изменились. Подготовьте новый черновик');
        // Reserve actual capacity in the same transaction as the order.
        // All ordinary transitions and external effects remain blocked.
        const {site,tariff}=snapshot.estimate;
        const {amount,interval,feePct}=view.proposal;
        const vehicle=await q.one<{brand:string;model:string|null}>('select brand,model from vehicles where id=$1 and owner_id=$2 for share',[snapshot.vehicleId,row.client_id]);
        if(!vehicle)throw conflict('planned_vehicle_changed','Обновите данные машины');
        const order=await q.one<{id:string}>(`insert into orders
          (client_id,created_by,vehicle_id,service,is_sos,performer_id,status,description,address,zone_id,
          tier,night,estimate,call_out_amount,client_fee_pct,payment_method,location_region,brand,model)
          values($1,$2,$3,$4,false,$5,'scheduled',$6,$7,$8,$9,$10,$11::jsonb,$12,$13,'online',$14,$15,$16)
          returning id`,[row.client_id,snapshot.createdBy,snapshot.vehicleId,snapshot.service,row.performer_id,
          snapshot.description,site.address,site.zoneId,site.tier,tariff.night,JSON.stringify({...tariff,hour:amount.hour}),
          amount.callOut,feePct,site.regionId,vehicle.brand,vehicle.model]);
        if(!order)throw Error('Scheduled order not persisted');
        const reserved=await q.one<Row>(`update performer_time_reservations
          set order_id=$2,status='confirmed',starts_at=$3,ends_at=$4,decided_by=$5,decision_at=$6,updated_at=$6,
          agreement_version=agreement_version+1 where id=$1 returning *`,
          [id,order.id,interval.startsAt,interval.endsAt,actor.id,at]);
        if(!reserved)throw Error('Planned capacity not persisted');
        await q.query(`insert into planned_order_schedules
          (order_id,reservation_id,price_id,work_starts_at,work_ends_at,activation_at,reserved_until)
          values($1,$2,$3,$4,$5,$6,$7)`,[order.id,id,draft.price_id,snapshot.workStartsAt,snapshot.workEndsAt,interval.startsAt,interval.endsAt]);
        // A lab confirmation writes an audit event, not an outbound alert.
        await q.query(`insert into performer_time_reservation_events
          (reservation_id,actor_id,event_type,before_status,after_status,details)
          values($1,$2,'planned_sandbox_confirmed','selected','confirmed',$3::jsonb)`,
          [id,actor.id,JSON.stringify({draftId,orderId:order.id,version:reserved.agreement_version})]);
        return result({id:order.id,work_starts_at:snapshot.workStartsAt,work_ends_at:snapshot.workEndsAt});
      },true,true);
    }catch(error){
      if((error as {code?:string})?.code==='23P01')throw conflict('reservation_overlap','Слот уже занят');
      throw error;
    }
  }

  /** Owner may cancel an as-yet unstarted sandbox visit. One transaction
   * releases exactly its capacity, keeping the order and schedule readable. */
  async cancelPlannedSandbox(actor:Actor,id:string,orderId:string,reason:string){
    identifier(orderId);
    if(this.db.driver!=='pg')throw notFound();
    const why=reason.trim();
    if(why.length<5||why.length>300)throw bad('bad_planned_cancel_reason','Укажите причину от 5 до 300 символов');
    return this.locked(id,actor,'client',async(q,row)=>{
      if(row.order_id!==orderId)throw notFound('Назначенная запись не найдена');
      const current=await q.one<{status:string}>(`
        SELECT o.status FROM orders o JOIN planned_order_schedules s ON s.order_id=o.id AND s.reservation_id=$2
        JOIN planned_order_intents i ON i.id=$3 AND i.owner_id=o.client_id AND i.vehicle_id=o.vehicle_id
        JOIN vehicles v ON v.id=i.vehicle_id AND v.owner_id=o.client_id
        JOIN users u ON u.id=o.client_id AND u.status='active' AND u.deleted_at IS NULL
          AND u.owner_id IS NULL AND 'client'=ANY(u.roles) AND NOT ('driver'=ANY(u.roles))
        WHERE o.id=$1 AND o.client_id=$4 AND o.performer_id=$5 AND NOT o.is_sos
          AND EXISTS(SELECT 1 FROM performer_time_reservation_events c WHERE c.reservation_id=s.reservation_id
            AND c.actor_id=o.client_id AND c.event_type='planned_sandbox_confirmed' AND c.details->>'orderId'=o.id::text)
        FOR UPDATE OF o FOR SHARE OF u,v,i`,[orderId,id,row.planned_intent_id,actor.id,row.performer_id]);
      if(!current)throw notFound('Назначенная запись не найдена');
      const result={kind:'sandbox_planned_cancelled' as const,reservationId:id,orderId,status:'cancelled' as const};
      if(current.status==='cancelled'&&row.status==='cancelled'){
        const prior=await q.one("select 1 from order_events where order_id=$1 and actor_id=$2 and type='planned_sandbox_cancelled' and data->>'reason'=$3",[orderId,actor.id,why]);
        if(prior)return result;
      }
      if(current.status!=='scheduled'||row.status!=='confirmed')
        throw conflict('planned_booking_changed','Заказ уже назначен к выезду или его состояние изменилось');
      const at=this.now();
      await q.query("insert into order_events(order_id,actor_id,type,data,created_at) values($1,$2,'planned_sandbox_cancelled',$3::jsonb,$4)",[orderId,actor.id,JSON.stringify({reason:why}),at]);
      const updated=await q.one(`update orders set status='cancelled',cancelled_at=$2,cancelled_by=$3,cancel_reason=$4
        where id=$1 and status='scheduled' returning id`,[orderId,at,actor.id,why]);
      if(!updated)throw Error('Sandbox planned order was not cancelled');
      // Existing terminal-order trigger has already released the linked row
      // and persisted its own audit event in this transaction.
      const released=await q.one(`select id from performer_time_reservations
        where id=$1 and order_id=$2 and status='cancelled' and cancelled_at=$3`,[id,orderId,at]);
      if(!released)throw Error('Sandbox planned reservation was not released');
      return result;
    },true,true);
  }

  // Final client confirmation of EXACTLY the version selected by the master.
  async confirm(actor:Actor,id:string,expected:number){
    version(expected);
    try{
      return await this.locked(id,actor,'client',async(q,row)=>{
        await this.parties(q,row.client_id,row.performer_id);
        if(row.planned_intent_id){
          await this.intentFor(q,row.planned_intent_id,row.client_id,row.performer_id);
          throw conflict('planned_checkout_required','Подтверждение записи требует отдельного согласования стоимости и создания заказа');
        }
        if(row.status==='confirmed'&&row.agreement_version===expected+1&&row.decided_by===actor.id){
          const prior=await q.one(`select 1 from performer_time_reservation_events
            where reservation_id=$1 and actor_id=$2 and event_type='client_confirmed'
            and details->>'version'=$3 limit 1`,[id,actor.id,String(expected+1)]);
          if(prior)return row;
        }
        this.changed(row,expected);
        if(row.status!=='selected'||row.selected_by!==row.performer_id)throw conflict('reservation_state','Мастер ещё не согласовал время');
        this.future(new Date(row.starts_at));
        if(await this.orders.busyWith(q,row.performer_id,null))
          throw conflict('performer_busy','Текущий выезд не завершён; время пока нельзя подтвердить');
        const next=(await q.one<Row>(`update performer_time_reservations set status='confirmed',
          decided_by=$2,decision_at=$3,updated_at=$3,agreement_version=agreement_version+1 where id=$1 returning *`,
          [id,actor.id,this.now()]))!;
        await this.event(q,next,actor.id,'client_confirmed',row.status,{version:next.agreement_version});
        return next;
      });
    }catch(e){
      if((e as {code?:string})?.code==='23P01')throw conflict('reservation_overlap','Это время уже занято подтверждённой записью');
      throw e;
    }
  }

  // A confirmed reservation stays confirmed, with its original reserved_span,
  // throughout negotiation. Client requests; master selects or counteroffers;
  // master may also initiate a selected proposal. Neither action moves the slot.
  async proposeMove(actor:Actor,id:string,expected:number,input:Span){
    version(expected);const [start,end]=span(input);
    return this.locked(id,actor,'either',async(q,row)=>{
      await this.parties(q,row.client_id,row.performer_id);
      const state=actor.id===row.performer_id?'selected':'proposed';
      if(row.status==='confirmed'&&row.agreement_version===expected+1&&
        row.move_state===state&&row.move_actor_id===actor.id&&
        same(row.move_starts_at,start)&&same(row.move_ends_at,end))return row;
      this.changed(row,expected);
      if(row.status!=='confirmed')throw conflict('reservation_state','Перенос доступен только для подтверждённой записи');
      this.future(new Date(row.starts_at));
      this.future(start);
      if(same(row.starts_at,start)&&same(row.ends_at,end))
        throw bad('reservation_same_time','Выберите другое время');
      const next=(await q.one<Row>(`update performer_time_reservations set
        move_state=$2,move_starts_at=$3,move_ends_at=$4,move_actor_id=$5,
        updated_at=$6,agreement_version=agreement_version+1
        where id=$1 returning *`,[id,state,start,end,actor.id,this.now()]))!;
      await this.event(q,next,actor.id,state==='selected'?'move_performer_selected':'move_client_requested',row.status,
        {startsAt:start,endsAt:end,previousStart:row.starts_at,previousEnd:row.ends_at,version:next.agreement_version});
      return next;
    });
  }

  // Client accepts the exact replacement selected by the performer.
  // Updating the same row avoids a moment with zero or two reservations.
  // The exclusion constraint checks the new span against ALL other confirmed
  // spans; rollback preserves the old interval and pending proposal on conflict.
  async confirmMove(actor:Actor,id:string,expected:number){
    version(expected);
    try{
      return await this.locked(id,actor,'client',async(q,row)=>{
        await this.parties(q,row.client_id,row.performer_id);
        // A generic confirmed row is NOT proof of a successful retry. Check
        // the version-specific event persisted in the same transaction.
        if(row.status==='confirmed'&&row.agreement_version===expected+1&&row.move_state===null){
          const prior=await q.one(`select 1 from performer_time_reservation_events
            where reservation_id=$1 and actor_id=$2 and event_type='move_confirmed'
            and details->>'version'=$3 limit 1`,[id,actor.id,String(expected+1)]);
          if(prior)return row;
        }
        this.changed(row,expected);
        if(row.status!=='confirmed'||row.move_state!=='selected'||row.move_actor_id!==row.performer_id||
          !row.move_starts_at||!row.move_ends_at)
          throw conflict('reservation_state','Мастер ещё не согласовал новое время');
        this.future(new Date(row.starts_at));
        this.future(new Date(row.move_starts_at));
        if(await this.orders.busyWith(q,row.performer_id,null))
          throw conflict('performer_busy','Текущий выезд не завершён; перенос пока нельзя подтвердить');
        const next=(await q.one<Row>(`update performer_time_reservations set
          starts_at=move_starts_at,ends_at=move_ends_at,
          move_state=null,move_starts_at=null,move_ends_at=null,move_actor_id=null,
          selected_by=$2,selected_at=$3,decided_by=$4,decision_at=$3,updated_at=$3,
          agreement_version=agreement_version+1 where id=$1 returning *`,
          [id,row.performer_id,this.now(),actor.id]))!;
        await this.event(q,next,actor.id,'move_confirmed',row.status,
          {previousStart:row.starts_at,previousEnd:row.ends_at,startsAt:next.starts_at,endsAt:next.ends_at,version:next.agreement_version});
        return next;
      });
    }catch(e){
      if((e as {code?:string})?.code==='23P01')throw conflict('reservation_overlap','Новое время занято; исходная запись сохранена');
      throw e;
    }
  }

  // Withdraw only the proposed move, never the appointment itself.
  async withdrawMove(actor:Actor,id:string,expected:number){
    version(expected);
    return this.locked(id,actor,'either',async(q,row)=>{
      if(row.status==='confirmed'&&row.agreement_version===expected+1&&row.move_state===null){
        const prior=await q.one(`select 1 from performer_time_reservation_events
          where reservation_id=$1 and actor_id=$2 and event_type='move_withdrawn'
          and details->>'version'=$3 limit 1`,[id,actor.id,String(expected+1)]);
        if(prior)return row;
      }
      this.changed(row,expected);
      if(row.status!=='confirmed'||!row.move_state)
        throw conflict('reservation_state','Нет предложения переноса');
      const next=(await q.one<Row>(`update performer_time_reservations set
        move_state=null,move_starts_at=null,move_ends_at=null,move_actor_id=null,
        updated_at=$2,agreement_version=agreement_version+1 where id=$1 returning *`,[id,this.now()]))!;
      await this.event(q,next,actor.id,'move_withdrawn',row.status,{version:next.agreement_version});
      return next;
    });
  }

  // Only this negotiation is released; a blocked pair may still cancel.
  async cancel(actor:Actor,id:string,expected:number,reason:string,linkedOnly=false){
    version(expected);
    if(typeof reason!=='string'||reason.trim().length<5||reason.trim().length>300)throw bad('bad_reservation_reason','Укажите причину от 5 до 300 символов');
    return this.locked(id,actor,'either',async(q,row)=>{
      if(linkedOnly){
        // A stale JWT cannot act as a former participant. Cancellation does not require the pair to remain eligible for new work.
        const live=await q.one(`select 1 from users where id=$1 and status='active' and deleted_at is null and
          (($1=$2 and owner_id is null and 'client'=any(roles) and not ('driver'=any(roles))) or
          ($1=$3 and roles && '{master,tow}'::text[])) for share`,[actor.id,row.client_id,row.performer_id]);
        if(!live)throw forbidden();
        if(row.status==='cancelled'&&row.agreement_version===expected+1){
          const prior=await q.one(`select 1 from performer_time_reservation_events where reservation_id=$1 and actor_id=$2 and event_type='cancelled' and details->>'version'=$3 and details->>'reason'=$4`,[id,actor.id,String(expected+1),reason.trim()]);
          if(prior)return row;
        }
      }else if(row.status==='cancelled'&&row.agreement_version===expected+1)return row;
      this.changed(row,expected);
      if(!['proposed','selected','confirmed'].includes(row.status))throw conflict('reservation_state','Запись уже завершена');
      const next=(await q.one<Row>(`update performer_time_reservations set status='cancelled',cancelled_at=$2,
        cancellation_reason=$3,updated_at=$2,move_state=null,move_starts_at=null,move_ends_at=null,move_actor_id=null,
        agreement_version=agreement_version+1 where id=$1 returning *`,[id,this.now(),reason.trim()]))!;
      await this.event(q,next,actor.id,'cancelled',row.status,{reason:reason.trim(),version:next.agreement_version});
      return next;
    },linkedOnly);
  }
}
