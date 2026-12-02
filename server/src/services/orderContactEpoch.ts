import type { Queryable } from '../db/index.ts';
import type { ContactEpochAuthority } from './orderContactDriverAuthority.ts';

type Scope = Parameters<ContactEpochAuthority['current']>[1];
type EpochRow = {
  order_id:string; client_id:string; vehicle_id:string; driver_id:string;
  order_generation:string; vehicle_generation:string; owner_generation:string; driver_generation:string;
};
const uuid = (v:unknown):v is string => typeof v==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
function generation(v:unknown):v is string {
  return typeof v==='string' && /^[1-9][0-9]{0,18}$/.test(v) && BigInt(v)<=9223372036854775807n;
}
/** Internal, transaction-bound provider. The deployment gate must be verified
 * independently; a caller or HTTP request must never supply it. */
export function createOrderContactEpochAuthority(policy: {
  verifiedDeployment(q:Queryable):Promise<boolean>;
}):ContactEpochAuthority {
  if(typeof policy?.verifiedDeployment!=='function')throw Error('verified contact epoch deployment required');
  return {
    async current(q,locked:Scope) {
      if(!locked || !uuid(locked.orderId)||!uuid(locked.clientId)||!uuid(locked.vehicleId)||
         !uuid(locked.driverId)||locked.driverId===locked.clientId)return null;
      const scope={...locked};
      try {
        if(await policy.verifiedDeployment(q)!==true)return null;
        const row=await q.one<EpochRow>(`select o.id::text as order_id,o.client_id::text as client_id,
          v.id::text as vehicle_id,v.driver_id::text as driver_id,
          o.contact_scope_generation::text as order_generation,
          v.contact_scope_generation::text as vehicle_generation,
          own.contact_scope_generation::text as owner_generation,
          d.contact_scope_generation::text as driver_generation
          from public.orders o
          join public.vehicles v on v.id=o.vehicle_id and v.owner_id=o.client_id
          join public.users own on own.id=o.client_id
          join public.users d on d.id=v.driver_id and d.owner_id=own.id
          where o.id=$1 and o.client_id=$2 and v.id=$3 and v.driver_id=$4
          for share of o,v,own,d`,[scope.orderId,scope.clientId,scope.vehicleId,scope.driverId]);
        if(!row||row.order_id!==scope.orderId||row.client_id!==scope.clientId||
           row.vehicle_id!==scope.vehicleId||row.driver_id!==scope.driverId)return null;
        const values=[row.order_generation,row.vehicle_generation,row.owner_generation,row.driver_generation];
        if(!values.every(generation))return null;
        // Exact durable versions, not a hash of current identities. Maximum 82 ASCII chars.
        if(await policy.verifiedDeployment(q)!==true)return null;
        return {...scope,scopeEpoch:'contact-v1:'+values.join('.')};
      }catch{return null;}
    }
  };
}
