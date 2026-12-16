import type { Db, Row } from '../db/index.ts';
import type { AuthUser } from '../http/router.ts';
import { forbidden, notFound, bad } from '../http/router.ts';

export type VehicleServiceKind = 'insurance' | 'inspection';
export type VehicleServiceStatus = 'submitted' | 'in_review' | 'need_documents' | 'sent_to_partner' | 'completed' | 'rejected' | 'cancelled';

const transitions: Record<VehicleServiceStatus, VehicleServiceStatus[]> = {
  submitted: ['in_review', 'rejected', 'cancelled'],
  in_review: ['need_documents', 'sent_to_partner', 'rejected', 'cancelled'],
  need_documents: ['in_review', 'cancelled'],
  sent_to_partner: ['completed', 'rejected', 'cancelled'],
  completed: [], rejected: [], cancelled: [],
};

export class VehicleServiceRequests {
  constructor(private db: Db) {}

  async mine(user: AuthUser) {
    const owner = user.owner_id ?? user.id;
    const allow = user.owner_id ? (await this.db.one<any>('select fleet from users where id=$1', [owner]))?.fleet?.allow : null;
    const kinds = user.owner_id ? (['insurance', 'inspection'] as const).filter(k => allow?.[k] === true) : ['insurance', 'inspection'];
    return this.db.query(
      `select r.*, v.brand, v.model, v.plate from vehicle_service_requests r
       join vehicles v on v.id=r.vehicle_id
       where r.owner_id=$1 and
         ($2::uuid = r.owner_id or (v.driver_id=$2 and exists (
            select 1 from users driver_u join users fleet_u
              on fleet_u.id=driver_u.owner_id
             where driver_u.id=$2 and driver_u.owner_id=r.owner_id
               and 'driver'=any(driver_u.roles)
               and (fleet_u.fleet->'allow'->>r.kind)::boolean is true
         )))
         and r.kind = any($3::text[])
       order by r.created_at desc`, [owner, user.id, kinds]);
  }

  async history(user: AuthUser, vehicleId: string) {
    const owner = user.owner_id ?? user.id;
    const vehicle = await this.db.one<any>(
      'select id, driver_id from vehicles where id=$1 and owner_id=$2', [vehicleId, owner]);
    if (!vehicle || (user.owner_id && vehicle.driver_id !== user.id)) throw notFound('Машина не найдена');
    const allow = user.owner_id ? (await this.db.one<any>('select fleet from users where id=$1', [owner]))?.fleet?.allow : null;
    const kinds = user.owner_id ? (['insurance', 'inspection'] as const).filter(k => allow?.[k] === true) : ['insurance', 'inspection'];
    return this.db.query(
      `select r.id, r.kind, r.status, r.requested_by, r.comment, r.staff_note, r.policy_expires_on, r.insurance_stage, r.created_at, r.updated_at,
              coalesce((
                select json_agg(json_build_object(
                  'status', e.status, 'policy_expires_on', e.policy_expires_on,
                  'note', e.note, 'changed_at', e.changed_at
                ) order by e.changed_at, e.id)
                from vehicle_service_request_events e where e.request_id=r.id
              ), '[]'::json) as events
       from vehicle_service_requests r
       where r.vehicle_id=$1 and r.owner_id=$2 and r.kind=any($3::text[])
         -- Authorization is repeated in the SAME PostgreSQL snapshot as
         -- the records. A separate vehicle check above is only a fast UX
         -- error and cannot grant access after a reassignment between reads.
         and ($4::uuid = r.owner_id or exists (
           select 1 from vehicles vv join users driver_u on driver_u.id=$4
             join users fleet_u on fleet_u.id=driver_u.owner_id
            where vv.id=r.vehicle_id and vv.owner_id=r.owner_id
              and vv.driver_id=driver_u.id and driver_u.owner_id=r.owner_id
              and 'driver'=any(driver_u.roles)
              and (fleet_u.fleet->'allow'->>r.kind)::boolean is true
         ))
       order by r.created_at desc`, [vehicleId, owner, kinds, user.id]);
  }

  async create(user: AuthUser, vehicleId: string | undefined, kind: VehicleServiceKind, comment?: string,
    insurance?: {agentId:string; details:{ applicant:{firstName:string;lastName:string;middleName?:string}; vehicle:Record<string,string>; consentAt?:string}}) {
    // A logged-in staff or contractor account is not a customer. Enforce
    // the same customer boundary in the SERVICE, even if the UI is bypassed.
    if (!user.roles?.some(role => role === 'client' || role === 'driver'))
      throw forbidden('Создать обращение может только клиент или водитель автопарка');
    const owner = user.owner_id ?? user.id;
    if (!vehicleId && (!insurance || kind !== 'insurance')) throw bad('bad_vehicle', 'Выберите автомобиль');
    if(insurance){
      const v=insurance.details.vehicle,year=Number(v.year),vin=v.vin.trim().toUpperCase().replace(/\s+/g,'');
      if(!/^\d{4}$/.test(v.year)||year<1960||year>2100)throw bad('insurance_year','Год выпуска: от 1960 до 2100');
      if(!/^[A-Z0-9-]{11,17}$/.test(vin)||!/[A-Z0-9]/.test(vin))throw bad('insurance_vin','VIN / номер рамы: 11–17 латинских букв, цифр или дефисов');
      if(v.plate.trim().length<3||v.plate.trim().length>24||!v.brand.trim()||v.brand.trim().length>90||!v.model.trim()||v.model.trim().length>90)throw bad('insurance_vehicle_fields','Проверьте марку, модель и госномер автомобиля');
    }
    // Lock the owner before duplicate lookup: simultaneous insurance submissions cannot create two identical cars.
    return this.db.tx(async (q) => {
      let resolvedId = vehicleId;
      if (!resolvedId) {
        if (user.owner_id) throw forbidden('Добавить автомобиль в парк может только владелец');
        await q.one('select id from users where id=$1 for update', [owner]);
        const v = insurance!.details.vehicle;
        const plate = v.plate.trim().toUpperCase().replace(/\s+/g, '');
        const vin = v.vin.trim().toUpperCase().replace(/\s+/g, '');
        const matches = await q.query<{id:string;brand:string;model:string;year:number;plate:string|null;vin:string|null}>(
          `select id,brand,model,year,plate,vin from vehicles where owner_id=$1
           and (upper(regexp_replace(coalesce(plate,''),'[[:space:]]+','','g'))=$2
             or upper(regexp_replace(coalesce(vin,''),'[[:space:]]+','','g'))=$3)`,
          [owner,plate,vin]);
        // VIN and plate are independent identifiers. Never silently merge records if they disagree.
        if (matches.length > 1 || (matches.length === 1 && (
          matches[0].brand.trim().toLowerCase() !== v.brand.trim().toLowerCase() ||
          (matches[0].model ?? '').trim().toLowerCase() !== v.model.trim().toLowerCase() ||
          Number(matches[0].year) !== Number(v.year) ||
          (!!matches[0].vin && matches[0].vin.trim().toUpperCase() !== vin) ||
          (!!matches[0].plate && matches[0].plate.trim().toUpperCase().replace(/\s+/g,'') !== plate)
        ))) throw bad('vehicle_conflict', 'VIN или госномер уже зарегистрирован с другими данными. Проверьте автомобиль.');
        if (matches.length === 1) {
          resolvedId = matches[0].id;
          // Legacy garage entries can lack VIN. Fill it only when no other value exists.
          if (!matches[0].vin) await q.query('update vehicles set vin=$2 where id=$1 and vin is null', [resolvedId,vin]);
        } else {
          const created = await q.one<{id:string}>(
            `insert into vehicles(owner_id,brand,model,year,plate,trailer_plate,vin)
             values ($1,$2,$3,$4,$5,$6,$7) returning id`,
            [owner,v.brand.trim(),v.model.trim(),Number(v.year),v.plate.trim(),v.trailerPlate?.trim() || null,vin]);
          resolvedId = created!.id;
        }
      }
      const locked = await q.one<any>(
        'select id, driver_id, brand, model, year, plate, vin from vehicles where id=$1 and owner_id=$2 for update', [resolvedId, owner]);
      if (!locked || (user.owner_id && locked.driver_id !== user.id)) throw notFound('Машина не найдена');
      if (insurance && vehicleId) {
        // A selected garage record must not be paired with an unrelated VIN or registration.
        const supplied = insurance.details.vehicle;
        const norm = (value: unknown) => String(value ?? '').trim().toUpperCase().replace(/\s+/g, '');
        if (norm(locked.brand) !== norm(supplied.brand) ||
            (locked.model && norm(locked.model) !== norm(supplied.model)) ||
            (locked.year && Number(locked.year) !== Number(supplied.year)) ||
            (locked.plate && norm(locked.plate) !== norm(supplied.plate)) ||
            (locked.vin && norm(locked.vin) !== norm(supplied.vin))) {
          throw bad('vehicle_conflict', 'Данные заявки не совпадают с выбранным автомобилем. Проверьте VIN, номер и характеристики.');
        }
        // Do not overwrite missing VIN from unverified client text: insurer must verify documents.
      }
      if (user.owner_id) {
        const settings = await q.one<any>('select fleet from users where id=$1 for share', [owner]);
        if (settings?.fleet?.allow?.[kind] !== true) throw forbidden('Владелец не разрешил эту услугу');
        const driver = await q.one<{id:string}>(
          "select id from users where id=$1 and owner_id=$2 and 'driver'=any(roles) and status='active' for share",
          [user.id, owner]);
        if (!driver) throw forbidden('Водитель больше не связан с этим автопарком');
      }
      const active = await q.one<{ id: string }>(
        `select id from vehicle_service_requests
         where owner_id=$1 and vehicle_id=$2 and kind=$3
           and status in ('submitted','in_review','need_documents','sent_to_partner')
         limit 1`, [owner, resolvedId, kind]);
      if (active) throw bad('duplicate_request', 'По этой машине уже есть активная заявка на эту услугу');
      if (insurance) {
        if (kind !== 'insurance') throw bad('invalid_kind', 'Агент выбирается только для страхования');
        const partner=await q.one<{id:string}>(`select id from users
          where id=$1 and 'insurer'=any(roles) and status='active' for share`,[insurance.agentId]);
        if(!partner)throw notFound('Страховой агент недоступен');
      }
      const created = insurance
        ? await q.one<any>(
          `insert into vehicle_service_requests(owner_id, requested_by, vehicle_id, kind, comment,
             assigned_to,status,insurance_stage,insurance_details)
           values ($1,$2,$3,$4,$5,$6::uuid,'sent_to_partner','received',$7::jsonb) returning *`,
          [owner,user.id,resolvedId,kind,comment??null,insurance.agentId,JSON.stringify(insurance.details)])
        : await q.one<any>(
          `insert into vehicle_service_requests(owner_id, requested_by, vehicle_id, kind, comment)
           values ($1,$2,$3,$4,$5) returning *`,
          [owner,user.id,resolvedId,kind,comment??null]);
      if (!created) throw notFound('Не удалось создать заявку');
      if(insurance)await q.query(`insert into insurance_thread_messages(request_id,sender_id,kind,body)
         values ($1,$2,'status','Заявка получена страховым агентом')`,[created.id,user.id]);
      return created;
    });
  }

  async cancel(user: AuthUser, id: string) {
    const owner = user.owner_id ?? user.id;
    const r = await this.db.one<any>(
      `update vehicle_service_requests set status='cancelled', updated_at=now()
       where id=$1 and owner_id=$2 and status in ('submitted','in_review','need_documents')
       and ($3::uuid = owner_id or (requested_by=$3 and exists (
         select 1 from vehicles v join users u on u.id=v.owner_id
           join users driver_u on driver_u.id=v.driver_id
         where v.id=vehicle_service_requests.vehicle_id and v.driver_id=$3
           and driver_u.owner_id=v.owner_id and 'driver'=any(driver_u.roles)
           and (u.fleet->'allow'->>vehicle_service_requests.kind)::boolean is true
       ))) returning *`, [id, owner, user.id]);
    if (!r) throw notFound('Заявка не найдена или её уже нельзя отменить');
    return r;
  }

  async setStatus(staff: AuthUser, id: string, status: VehicleServiceStatus, note?: string, policyExpiresOn?: string) {
    // Staff role is enforced at the route as well as here.
    const isStaff = staff.roles?.some((role: string) => ['admin', 'moderator'].includes(role));
    const isInsurer = staff.roles?.includes('insurer');
    if (!isStaff && !isInsurer) throw forbidden('Нет доступа к обработке заявок');
    return this.db.tx(async (q) => {
      const current = await q.one<any>('select * from vehicle_service_requests where id=$1 for update', [id]);
      if (isInsurer && !isStaff && (current?.kind !== 'insurance' || current?.assigned_to !== staff.id ||
        current?.status !== 'sent_to_partner' || !['completed', 'rejected'].includes(status))) {
        throw forbidden('Можно изменять только назначенные вам страховые заявки');
      }
      if (!current) throw notFound('Заявка не найдена');
      // Inspection forwarding is atomic with partner assignment, never a generic status edit.
      if (current.kind === 'inspection' && status === 'sent_to_partner')
        throw bad('inspection_assignment_required', 'Передайте техосмотр через назначение оператора');
      // New manual quote workflow only completes after selected offer + encrypted PDF.
      if (current.insurance_stage && status === 'completed')
        throw bad('quote_workflow_required', 'Готовый полис отправляется через страховую переписку');
      if (!transitions[current.status as VehicleServiceStatus]?.includes(status)) throw bad('invalid_status', 'Недопустимый переход статуса');
      if (['rejected', 'need_documents'].includes(status) && !note?.trim()) {
        throw bad('missing_status_reason', 'Укажите причину отказа или список необходимых документов');
      }
      if (policyExpiresOn && (current.kind !== 'insurance' || status !== 'completed')) throw bad('invalid_expiry', 'Срок полиса указывается при завершении страхования');
      if (status === 'completed' && current.kind === 'insurance') {
        const expiry = policyExpiresOn ?? (current.policy_expires_on instanceof Date ? current.policy_expires_on.toISOString().slice(0, 10) : current.policy_expires_on);
        if (!expiry || !/^\d{4}-\d{2}-\d{2}$/.test(String(expiry))) {
          throw bad('invalid_expiry', 'Для завершения страхования укажите дату окончания полиса');
        }
        const parsed = new Date(String(expiry) + 'T00:00:00Z');
        if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== String(expiry)) {
          throw bad('invalid_expiry', 'Некорректная дата окончания полиса');
        }
        // A newly completed policy must still be valid on the completion date.
        const today = new Date().toISOString().slice(0, 10);
        if (String(expiry) <= today) {
          throw bad('expired_policy', 'Дата окончания нового полиса должна быть позже сегодняшнего дня');
        }
      }
      const updated = await q.one(
        `update vehicle_service_requests set status=$2, staff_note=$3,
           policy_expires_on=coalesce($4::date, policy_expires_on), updated_at=now()
         where id=$1 returning *`, [id, status, note?.trim() || null, policyExpiresOn ?? null]);
      // assigned_to is the selected insurance/inspection PARTNER, never the
      // administrator/moderator reviewing a status. Assignment has its own API.
      if (!updated) throw notFound('Заявка не найдена');
      return updated;
    });
  }

  /** Renew the expiry date and re-arm reminders for the new policy term. */
  async renewPolicy(user: AuthUser, id: string, expiresOn: string) {
    if (user.owner_id) throw forbidden('Продлить дату полиса может только владелец');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) throw bad('invalid_expiry', 'Некорректная дата окончания полиса');
    const parsed = new Date(expiresOn + 'T00:00:00Z');
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== expiresOn) {
      throw bad('invalid_expiry', 'Некорректная дата окончания полиса');
    }
    const updated = await this.db.one(
      `update vehicle_service_requests
          set policy_expires_on=$3::date,
              reminder_30_sent_at=null, reminder_7_sent_at=null, reminder_1_sent_at=null,
              updated_at=now()
        where id=$1 and owner_id=$2 and kind='insurance' and status='completed'
          and $3::date > current_date
          and (policy_expires_on is distinct from $3::date)
        returning *`, [id, user.id, expiresOn]);
    if (!updated) throw notFound('Завершённый полис не найден или дата не изменилась');
    return updated;
  }

  /** Notify a driver only while they remain assigned to this vehicle and the owner permits the service. */
  async recipients(request: Row) {
    const drivers = await this.db.query<{ id: string }>(
      `select v.driver_id as id from vehicles v join users u on u.id=v.owner_id
        join users driver_u on driver_u.id=v.driver_id
       where v.id=$1 and v.owner_id=$2 and v.driver_id=$3
         and driver_u.owner_id=v.owner_id and 'driver'=any(driver_u.roles)
         and (u.fleet->'allow'->>$4)::boolean is true`,
      [request.vehicle_id, request.owner_id, request.requested_by, request.kind],
    );
    return [request.owner_id, ...drivers.map((row) => row.id)];
  }

  /** Admin assigns a submitted insurance request after forwarding it to a verified partner role. */
  async assignInsurer(staff: AuthUser, requestId: string, insurerId: string) {
    if (!staff.roles?.some((role: string) => ['admin', 'moderator'].includes(role))) throw forbidden('Нет доступа');
    return this.db.tx(async (q) => {
      const partner = await q.one<{ id: string }>(
        `select id from users where id=$1 and 'insurer'=any(roles) and status='active' for share`, [insurerId]);
      if (!partner) throw notFound('Страховщик не найден');
      const request = await q.one(
        `update vehicle_service_requests set assigned_to=$3, updated_at=now()
         where id=$1 and kind='insurance' and status='sent_to_partner'
           and exists (select 1 from users where id=$2 and roles && '{admin,moderator}'::text[])
         returning *`, [requestId, staff.id, insurerId]);
      if (!request) throw notFound('Заявка не передана партнёру');
      await q.query(
        `insert into audit_log(actor_id, action, target, data) values ($1,$2,$3,$4)`,
        [staff.id, 'insurance.assign', requestId, { insurerId }],
      );
      return request;
    });
  }

  async inspectionPartners(staff: AuthUser) {
    if (!staff.roles?.some(role=>['admin','moderator'].includes(role))) throw forbidden('Нет доступа');
    return this.db.query<{id:string;name:string|null}>(
      `select id,name from users where roles && '{insurer,inspection_operator}'::text[]
       and status='active' order by name,id`);
  }

  async insurers(staff: AuthUser) {
    if (!staff.roles?.some((role: string) => ['admin', 'moderator'].includes(role))) throw forbidden('Нет доступа');
    return this.db.query<{ id: string; name: string | null }>(
      `select id, name from users where 'insurer'=any(roles) and status='active' order by name, id`);
  }

  async insurerQueue(user: AuthUser) {
    if (!user.roles?.includes('insurer')) throw forbidden('Нет доступа');
    return this.db.query(
      `select r.id, r.kind, r.status, r.comment, r.staff_note, r.created_at, r.updated_at,
              r.policy_expires_on, r.insurance_stage, v.brand, v.model, v.plate
       from vehicle_service_requests r join vehicles v on v.id=r.vehicle_id
       where r.kind='insurance' and r.assigned_to=$1
       order by r.created_at desc limit 100`, [user.id]);
  }

  // The new queue contract leaves installed clients' legacy arrays intact.
  // Counts and selected rows are derived from one SQL snapshot, before LIMIT.
  async insurerPage(user:AuthUser,view:'active'|'history'|'all',page:number,search='',group:'action'|'working'|null=null) {
    if(!user.roles?.includes('insurer'))throw forbidden('Нет доступа');
    return this.serviceQueuePage(user,false,'insurance',view,page,search,group);
  }

  async inspectionPage(user:AuthUser,view:'active'|'history'|'all',page:number,search='') {
    if(!user.roles?.some(role=>['insurer','inspection_operator'].includes(role)))throw forbidden('Нет доступа');
    return this.serviceQueuePage(user,false,'inspection',view,page,search);
  }

  async inspectionDetail(user:AuthUser,id:string) {
    if(!user.roles?.some(role=>['insurer','inspection_operator'].includes(role)))throw forbidden('Нет доступа');
    const result=await this.db.one<Row>(`select r.id,r.kind,r.status,r.comment,r.staff_note,r.created_at,r.updated_at,
      v.brand,v.model,v.plate,v.year,v.vin,
      (select min(e.changed_at) from vehicle_service_request_events e where e.request_id=r.id
        and e.status=r.status and e.status in ('completed','rejected')) as result_at
      from vehicle_service_requests r join vehicles v on v.id=r.vehicle_id
      join users u on u.id=r.assigned_to
      where r.id=$2 and r.kind='inspection' and r.assigned_to=$1
        and u.status='active' and u.deleted_at is null and u.roles && '{insurer,inspection_operator}'::text[]`,
      [user.id,id]);
    if(!result)throw notFound('Назначенный техосмотр не найден');
    return result;
  }

  async adminPage(user:AuthUser,kind:VehicleServiceKind|null,view:'active'|'history'|'all',page:number,search='',assignment:'all'|'assigned'|'unassigned'='all',partner:string|null=null,needsAction=false) {
    if(!user.roles?.includes('admin'))throw forbidden('Нет доступа');
    return this.serviceQueuePage(user,true,kind,view,page,search,null,assignment,partner,needsAction);
  }

  private async serviceQueuePage(user:AuthUser,staff:boolean,kind:VehicleServiceKind|null,
      view:'active'|'history'|'all',page:number,rawSearch:string,group:'action'|'working'|null=null,
      assignment:'all'|'assigned'|'unassigned'='all',partner:string|null=null,needsAction=false) {
    if(!['active','history','all'].includes(view)||(group!==null&&(view!=='active'||!['action','working'].includes(group)))||!Number.isSafeInteger(page)||page<1||page>1_000_000)
      throw bad('invalid_queue_page','Некорректная страница заявок');
    const pageSize=30;
    // PostgreSQL LIKE treats %, _ and backslash as special. Escape rather
    // than remove them: a punctuation-only search must not become an empty query.
    const search=rawSearch.trim().slice(0,100).replace(/[%_\\]/g,'\\$&');
    // Only a complete recognized passenger/truck plate receives an alternate
    // spelling. Partial searches, other identifiers and LIKE escaping stay intact.
    const compact=rawSearch.trim().toUpperCase().replace(/\s+/g,'');
    const plateSearch=!staff&&kind==='inspection'&&/^[ABEKMHOPCTYXАВЕКМНОРСТУХ]\d{3}[ABEKMHOPCTYXАВЕКМНОРСТУХ]{2}\d{2,3}$/.test(compact)
      ?compact.replace(/[ABEKMHOPCTYX]/g,c=>'АВЕКМНОРСТУХ'['ABEKMHOPCTYX'.indexOf(c)]):null;
    // Static projections: a partner never receives full staff/insurance details.
    const projection=staff
      ? `r.*,v.brand,v.model,v.plate,
          (select u.name from users u where u.id=r.assigned_to) as assigned_name,
          case when r.kind='inspection' then coalesce((select json_agg(json_build_object(
            'status',e.status,'note',e.note,'changed_at',e.changed_at) order by e.changed_at,e.id)
            from vehicle_service_request_events e where e.request_id=r.id),'[]'::json) else '[]'::json end as events,
          exists(select 1 from partner_finance_entries p where p.request_id=r.id and p.entry_type='accrual') as has_partner_accrual`
      : kind==='inspection'
        ? `r.id,r.kind,r.status,r.comment,r.staff_note,r.created_at,r.updated_at,v.brand,v.model,v.plate`
        : `r.id,r.kind,r.status,r.comment,r.staff_note,r.created_at,r.updated_at,
          r.policy_expires_on,r.insurance_stage,v.brand,v.model,v.plate`;
    const result=await this.db.one<{allowed:boolean;active:number;history:number;action:number;working:number;completed:number;stages:Record<string,number>;items:Row[]}>(`
      with actor as (
        select id from users where id=$1 and status='active' and deleted_at is null
          and (($2::boolean and 'admin'=any(roles)) or (not $2::boolean and
            (($3::text='insurance' and 'insurer'=any(roles)) or
             ($3::text='inspection' and roles && '{insurer,inspection_operator}'::text[]))))
      ), scoped as (
        select r.id,r.status,r.kind,r.insurance_stage,r.created_at,
          case when $2::boolean and $5::text='history' then coalesce((select max(e.changed_at)
            from vehicle_service_request_events e where e.request_id=r.id and e.status in ('completed','rejected','cancelled')),r.updated_at)
            else r.created_at end as sort_at
          from vehicle_service_requests r join vehicles v on v.id=r.vehicle_id
          where exists(select 1 from actor)
            and ($2::boolean or (r.assigned_to=$1 and r.kind=$3::text))
            and ($3::text is null or r.kind=$3)
            and ($8::text='all' or (r.assigned_to is not null)=($8::text='assigned'))
            and ($9::uuid is null or r.assigned_to=$9)
            and (not $10::boolean or (r.status not in ('completed','rejected','cancelled') and
              (r.assigned_to is null or r.status in ('submitted','in_review','need_documents') or r.insurance_stage in ('received','selected'))))
            and ($4::text='' or r.id::text ilike '%'||$4||'%'
              or coalesce(v.plate,'') ilike '%'||$4||'%'
              or ($11::text is not null and translate(upper(regexp_replace(coalesce(v.plate,''),'[[:space:]]+','','g')),'ABEKMHOPCTYX','АВЕКМНОРСТУХ')=$11::text)
              or coalesce(v.brand,'') ilike '%'||$4||'%'
              or coalesce(v.model,'') ilike '%'||$4||'%'
              or (not $2::boolean and coalesce(r.comment,'') ilike '%'||$4||'%'))
      ), selected as (
        select id,sort_at from scoped where ($5::text='all' or (status in ('completed','rejected','cancelled'))=($5::text='history'))
          and ($7::text is null or (status not in ('completed','rejected','cancelled') and
            (coalesce(insurance_stage,'') in ('','received','selected'))=($7::text='action')))
        order by sort_at desc,id desc limit 30 offset $6
      ), stage_counts as (
        select coalesce(insurance_stage,'unclassified') as stage,count(*)::int as n from scoped
        where kind='insurance' and status not in ('completed','rejected','cancelled') group by 1
      )
      select exists(select 1 from actor) as allowed,
        (select count(*)::int from scoped where status not in ('completed','rejected','cancelled')) as active,
        (select count(*)::int from scoped where status in ('completed','rejected','cancelled')) as history,
        (select count(*)::int from scoped where status not in ('completed','rejected','cancelled') and coalesce(insurance_stage,'') in ('','received','selected')) as action,
        (select count(*)::int from scoped where status not in ('completed','rejected','cancelled') and coalesce(insurance_stage,'') not in ('','received','selected')) as working,
        (select count(*)::int from scoped where status='completed') as completed,
        coalesce((select json_object_agg(stage,n) from stage_counts),'{}'::json) as stages,
        coalesce((select json_agg(to_jsonb(p)-'sort_at' order by p.sort_at desc,p.id desc) from (
          select ${projection},s.sort_at from selected s join vehicle_service_requests r on r.id=s.id
            join vehicles v on v.id=r.vehicle_id
        ) p),'[]'::json) as items`,
      [user.id,staff,kind,search,view,(page-1)*pageSize,group,assignment,partner,needsAction,plateSearch]);
    if(!result?.allowed)throw forbidden('Нет доступа');
    return {active:result.active,history:result.history,action:result.action,working:result.working,completed:result.completed,stages:result.stages,items:result.items,page,pageSize};
  }

  async assignInspection(staff: AuthUser, requestId: string, partnerId: string) {
    if (!staff.roles?.some(role => ['admin','moderator'].includes(role))) throw forbidden('Нет доступа');
    return this.db.tx(async q => {
      const partner = await q.one<{id:string}>(
        `select id from users where id=$1 and roles && '{insurer,inspection_operator}'::text[] and status='active' for share`, [partnerId]);
      if (!partner) throw notFound('Партнёр техосмотра не найден');
      const request = await q.one<any>(
        `update vehicle_service_requests set assigned_to=$3, status='sent_to_partner', updated_at=now()
         where id=$1 and kind='inspection' and (status in ('submitted','in_review')
           or (status='sent_to_partner' and assigned_to is null))
           and exists(select 1 from users where id=$2 and roles && '{admin,moderator}'::text[])
         returning *`, [requestId,staff.id,partnerId]);
      if (!request) throw bad('inspection_not_assignable','Техосмотр нельзя назначить на этом этапе');
      await q.query('insert into audit_log(actor_id,action,target,data) values ($1,$2,$3,$4)',
        [staff.id,'inspection.assign',requestId,{partnerId}]);
      return request;
    });
  }

  async updateInspection(user: AuthUser, requestId: string, status: 'completed'|'rejected', note?: string) {
    if (!user.roles?.some(role=>['insurer','inspection_operator'].includes(role))) throw forbidden('Нет доступа');
    return this.db.tx(async q => {
      const current = await q.one<any>(
        'select * from vehicle_service_requests where id=$1 for update', [requestId]);
      if (!current || current.kind !== 'inspection' || current.assigned_to !== user.id)
        throw notFound('Назначенный техосмотр не найден');
      if (current.status !== 'sent_to_partner')
        throw bad('invalid_status','Техосмотр уже обработан или ещё не передан партнёру');
      if (status === 'rejected' && !note?.trim())
        throw bad('missing_status_reason','Укажите причину отказа');
      const updated = await q.one<any>(
        `update vehicle_service_requests set status=$2, staff_note=$3, updated_at=now()
         where id=$1 and kind='inspection' and assigned_to=$4 returning *`,
        [requestId,status,note?.trim()||null,user.id]);
      await q.query('insert into audit_log(actor_id,action,target,data) values ($1,$2,$3,$4)',
        [user.id,'inspection.status',requestId,{status,note:note?.trim()||null}]);
      return updated;
    });
  }

  async inspectionQueue(user: AuthUser) {
    if (!user.roles?.some(role=>['insurer','inspection_operator'].includes(role))) throw forbidden('Нет доступа');
    // Only inspections assigned to this partner; insurance data never leaks into this workspace.
    return this.db.query(
      `select r.id, r.kind, r.status, r.comment, r.staff_note, r.created_at, r.updated_at,
              v.brand, v.model, v.plate
       from vehicle_service_requests r join vehicles v on v.id=r.vehicle_id
       where r.kind='inspection' and r.assigned_to=$1
       order by r.created_at desc limit 100`, [user.id]);
  }

  async queue(staff: AuthUser, kind?: VehicleServiceKind) {
    if (!staff.roles?.some((role: string) => ['admin', 'moderator'].includes(role))) throw forbidden('Нет доступа');
    return this.db.query(
      `select r.*, v.brand, v.model, v.plate,
              exists(select 1 from partner_finance_entries p
                     where p.request_id=r.id and p.entry_type='accrual') as has_partner_accrual
       from vehicle_service_requests r
       join vehicles v on v.id=r.vehicle_id
       where ($1::text is null or r.kind=$1) order by r.created_at desc limit 200`, [kind ?? null]);
  }
}
