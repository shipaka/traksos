import type {Queryable} from '../db/index.ts';
import {assertRegionalTariff,type ServiceRegion} from '../domain/regionalCoverage.ts';
import type {InviteHintScope} from './nextWorkExistingInviteHint.ts';
import type {InviteHintResidualPolicy} from './nextWorkInviteEligibility.ts';

type Evidence={service:string;location_region:ServiceRegion|null;zone_id:string|null;
  address:string|null;lat:number|null;lng:number|null;vehicle_id:string|null;client_id:string;created_by:string};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
async function read(q:Queryable,s:InviteHintScope,d:string,o:string){
  const row=await q.one<Evidence>(`
    select o.service,o.location_region,o.zone_id,o.address,o.lat,o.lng,o.vehicle_id,o.client_id,o.created_by
      from orders o join order_dispatch d on d.order_id=o.id
      join sessions t on t.user_id=d.performer_id join users u on u.id=t.user_id
      where d.id=$1 and o.id=$2 and d.performer_id=$3 and t.token_hash=$4
        and t.expires_at>clock_timestamp() and u.status='active' and 'master'=any(u.roles)
        and u.admin_preview_until is null and o.status='searching' and o.performer_id is null
        and d.status='ringing' and d.ring_until>clock_timestamp() and d.sent_at is not null`,
    [d,o,s.performerId,s.sessionHash]);
  if(!row||!uuid(row.client_id)||!uuid(row.created_by)||!uuid(row.vehicle_id)||
    (row.location_region!=='spb'&&row.location_region!=='lo')||
    typeof row.lat!=='number'||typeof row.lng!=='number'||(row.lat===0&&row.lng===0))return null;
  assertRegionalTariff({service:row.service,regionId:row.location_region,zoneId:row.zone_id,
    address:row.address,lat:row.lat,lng:row.lng},true);
  return JSON.stringify(row);
}
/** Reuse the canonical geographic tariff gate; it is not proof of vehicle ACL,
 * performer service area, account authority or true location. Those remain
 * mandatory in the independent same-transaction residual. */
export class NextWorkRegionalAuthority implements InviteHintResidualPolicy{
  constructor(private readonly remaining:InviteHintResidualPolicy){}
  async permits(q:Queryable,s:InviteHintScope,d:string,o:string):Promise<boolean>{
    if(!uuid(s.performerId)||!uuid(s.completedOrderId)||!uuid(d)||!uuid(o)||o===s.completedOrderId||
      !/^[0-9a-f]{64}$/.test(s.sessionHash))return false;
    try{
      const before=await read(q,s,d,o);
      if(!before||await this.remaining.permits(q,s,d,o)!==true)return false;
      return await read(q,s,d,o)===before;
    }catch{return false;}
  }
}
