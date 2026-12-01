import {createHash} from 'node:crypto';
import type {Queryable} from '../db/index.ts';

export interface LocationRevisionScope {orderId:string;ownerId:string;performerId:string}
export interface LocationRevisionFence {
  orderRevision:string;authorityEpoch:string;
  // Row revisions only, NOT complete authorization, tariff or financial proof.
  coverage:'row_revisions_only';
}
type OrderRow={id:string;client_id:string;performer_id:string|null;revision:string};
type UserRow={id:string;revision:string};
type ProfileRow={user_id:string;revision:string};
const MAX=9223372036854775807n;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
function positiveBigint(v:unknown):bigint|null{
  if(typeof v!=='string'||! /^[1-9][0-9]{0,18}$/.test(v))return null;
  const n=BigInt(v);return n<=MAX?n:null;
}
export function isForwardLocationOrderRevision(before:unknown,after:unknown):boolean{
  if(typeof before!=='string'||typeof after!=='string'||!before.startsWith('r:')||!after.startsWith('r:'))return false;
  const a=positiveBigint(before.slice(2)),b=positiveBigint(after.slice(2));
  return a!==null&&b!==null&&b>a;
}
/** Only within caller-owned PG transaction; same order -> users -> profile
 * ordering as T6. Missing candidate columns are an integration error, not
 * a reason to synthesize a revision. Never expose as an HTTP authorization. */
export async function readLocationRevisionFence(q:Queryable,scope:Readonly<LocationRevisionScope>):Promise<LocationRevisionFence|null>{
  if(!scope||!uuid(scope.orderId)||!uuid(scope.ownerId)||!uuid(scope.performerId)||scope.ownerId===scope.performerId)return null;
  const s={...scope};
  const order=await q.one<OrderRow>(`select id,client_id,performer_id,location_guard_revision::text as revision
    from orders where id=$1 and client_id=$2 and performer_id=$3 for update`,[s.orderId,s.ownerId,s.performerId]);
  if(!order||order.id!==s.orderId||order.client_id!==s.ownerId||order.performer_id!==s.performerId||
    positiveBigint(order.revision)===null)return null;
  const users=await q.query<UserRow>(`select id,location_guard_revision::text as revision
    from users where id in ($1,$2) order by id for update`,[s.ownerId,s.performerId]);
  const owner=users.find(u=>u.id===s.ownerId),performer=users.find(u=>u.id===s.performerId);
  if(users.length!==2||!owner||!performer||positiveBigint(owner.revision)===null||positiveBigint(performer.revision)===null)return null;
  const profile=await q.one<ProfileRow>(`select user_id,location_guard_revision::text as revision
    from performer_profiles where user_id=$1 for update`,[s.performerId]);
  if(!profile||profile.user_id!==s.performerId||positiveBigint(profile.revision)===null)return null;
  const epoch=createHash('sha256').update(JSON.stringify(['location-authority-row-epoch-v1',s.orderId,
    s.ownerId,owner.revision,s.performerId,performer.revision,profile.revision])).digest('hex');
  return {orderRevision:'r:'+order.revision,authorityEpoch:'a:'+epoch,coverage:'row_revisions_only'};
}
