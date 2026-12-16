import type { Db } from '../db/index.ts';
import { bad, notFound, type AuthUser } from '../http/router.ts';
import { maskPhones } from '../util.ts';

type Workshop = {
  id:string; name:string; lat:number|null; lng:number|null;
  verification:string; paused:boolean; accepts_current:boolean;
  public_map_location_verified_at:string|null;
  owner_active:boolean; owner_service:boolean; location_review_current:boolean;
};
type PublicPoint = { id:string; kind:'service'; name:string; lat:number; lng:number };

function validStationaryPosition(lat:unknown,lng:unknown):boolean {
  const y=Number(lat),x=Number(lng);
  return lat!==null && lng!==null && Number.isFinite(y) && Number.isFinite(x) &&
    y>=-90 && y<=90 && x>=-180 && x<=180 && !(x===0 && y===0);
}

/**
 * Explicit public stationary address opt-in only. NEVER read or return
 * performer_profiles.lat/lng, route samples, clients or live mobile GPS.
 * A display name is published only after the workshop operator opts in.
 */
export class PublicPartnerMap {
  constructor(private readonly db:Db) {}

  async list(need:string|null=null):Promise<{source:'verified_stationary_opt_in';points:PublicPoint[];need?:'refrigeration'|'truck_wash'}> {
    if(need!==null && need!=='refrigeration' && need!=='truck_wash')throw bad('bad_need','Неизвестная специализация карты');
    const rows=await this.db.query<{id:string;name:string;lat:number;lng:number}>(`
      select c.id,c.name,c.lat,c.lng
        from service_centers c
        join users u on u.id=c.owner_id
       where c.public_map_opt_in=true
         -- Consent must be AFTER an independent stationary-coordinate review.
         -- A legacy/stale opt-in must not claim a verified GPS position.
         and c.public_map_opted_at is not null
         and c.public_map_opted_at <= now()
         and c.public_map_location_verified_at is not null
         and c.public_map_location_verified_at <= c.public_map_opted_at
         and c.public_map_location_verified_at <= now()
         and c.verification='approved'
         and c.paused=false
         and c.accepts_confirmed_at between now() - interval '7 days' and now()
         and u.status='active'
         and u.deleted_at is null
         and 'service'=any(u.roles)
         and c.lat between -90 and 90 and c.lng between -180 and 180
         and not(c.lat=0 and c.lng=0)
         and ($1::text is null or c.staff ->> ($1::text) in ('own','invite'))
       order by c.id
       limit 10000`,[need]);
    return {source:'verified_stationary_opt_in',...(need===null?{}:{need}),
      points:rows.filter(r=>validStationaryPosition(r.lat,r.lng) && String(r.name ?? '').trim().length>0)
        .map(r=>({id:r.id,kind:'service',
          name:maskPhones(String(r.name ?? '').trim()).text.slice(0, 100),
          lat:Number(r.lat),lng:Number(r.lng)}))};
  }

  async visibility(user:AuthUser,enabled:boolean) {
    // Lock the same station row that profile edits and staff geo review update.
    // Otherwise an enabling request can read the old approved GPS, race a
    // location deletion/review, and write stale consent after its revocation.
    return this.db.tx(async q=>{
      const center=await q.one<Workshop>(`select c.id,c.name,c.lat,c.lng,
        c.verification,c.paused,
        (c.accepts_confirmed_at between now() - interval '7 days' and now()) as accepts_current,
        c.public_map_location_verified_at,
        (u.status='active' and u.deleted_at is null) as owner_active,
        ('service'=any(u.roles)) as owner_service,
        (c.public_map_location_verified_at <= now()) as location_review_current
        from service_centers c join users u on u.id=c.owner_id
        where c.owner_id=$1 for update of c for share of u`,[user.id]);
      if(!center)throw notFound('Сначала заполните карточку СТО');
      if(enabled && (!center.owner_active || !center.owner_service ||
        center.verification!=='approved' || center.paused ||
        !center.accepts_current || !center.public_map_location_verified_at ||
        !center.location_review_current ||
        !validStationaryPosition(center.lat,center.lng)))
        throw bad('public_map_not_ready',
          'Публичная карта доступна лишь СТО с проверенным адресом, подтверждёнными за последние 7 дней услугами и согласием на публикацию.');
      const row=await q.one<{public_map_opt_in:boolean;public_map_opted_at:string|null}>(`
        update service_centers
           set public_map_opt_in=$2,
               public_map_opted_at=case when $2 then now() else null end
         where owner_id=$1 returning public_map_opt_in,public_map_opted_at`,[user.id,enabled]);
      return {enabled:!!row?.public_map_opt_in,optedAt:row?.public_map_opted_at??null,
        note:'Только стационарные подтверждённые координаты СТО. Текущий GPS мастеров не публикуется.'};
    });
  }
}
