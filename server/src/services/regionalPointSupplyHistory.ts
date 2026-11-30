import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {readRegionalPointSupply} from './regionalPointSupply.ts';

type Point=Parameters<typeof readRegionalPointSupply>[1];
type Policy=Parameters<typeof readRegionalPointSupply>[2];
type Environment=Parameters<typeof readRegionalPointSupply>[3];
// Internal configuration only. Never construct from an order, guest GPS or arbitrary request.
export type FixedSupplyScope={pointId:string;region:'spb'|'lo';zone:string;point:Point;policy:Policy;cadenceSeconds:300|600|900|1800|3600};
type Stored={bucket_start:Date;observed_at:Date;coverage:'partial'|'unavailable';nearby_count:number|null;unknown_position_count:number|null;outside_radius_count:number|null};
const zoneMap={spb:['spb'],lo:['kad30','gat','tos','vyb','lug','kir','ust']} as const;
export function supplyScopeHash(s:FixedSupplyScope){
  if(!/^[a-zA-Z0-9_-]{1,64}$/.test(s.pointId)||!Object.hasOwn(zoneMap,s.region)||
     !(zoneMap[s.region] as readonly string[]).includes(s.zone)||![300,600,900,1800,3600].includes(s.cadenceSeconds))
    throw new Error('Invalid fixed supply configuration');
  const p=s.point,q=s.policy;
  return createHash('sha256').update(JSON.stringify(['point-supply-v1',s.pointId,s.region,s.zone,p.service,p.lat,p.lng,
    p.brand,p.groupTrip,p.cargo??null,q.radiusKm,q.maxLocationAgeMs,q.cashDebtLimit,s.cadenceSeconds])).digest('hex');
}
const storedColumns='bucket_start,observed_at,coverage,nearby_count,unknown_position_count,outside_radius_count';
export async function captureFixedSupply(db:Db,s:FixedSupplyScope,environment:Environment){
  const hash=supplyScopeHash(s);
  if(environment!=='production')return null;
  return db.tx(q=>storeCurrentSupply(q,s,hash,environment));
}
async function storeCurrentSupply(q:Queryable,s:FixedSupplyScope,hash:string,environment:Environment){
    // Source reads its own DB statement clock. A late job never backfills a prior slot.
    const observation=await readRegionalPointSupply(q,s.point,s.policy,environment);
    if(!observation.observedAt)throw new Error('Missing source observation timestamp');
    const at=new Date(observation.observedAt);
    const interval=s.cadenceSeconds*1000;
    const bucket=new Date(Math.floor(+at/interval)*interval);
    const counts=observation.counts;
    const params=[hash,bucket,s.cadenceSeconds,at,observation.coverage,
      counts?.nearbyVerifiedOnline??null,counts?.eligibleUnknownPosition??null,counts?.eligibleFreshOutsideRadius??null];
    const inserted=await q.one<Stored>(`insert into regional_point_supply_history
      (scope_hash,bucket_start,cadence_seconds,observed_at,coverage,nearby_count,unknown_position_count,outside_radius_count)
      values($1,$2,$3,$4,$5,$6,$7,$8) on conflict(scope_hash,bucket_start) do nothing returning ${storedColumns}`,params);
    if(inserted)return {scopeHash:hash,replayed:false,observation:inserted};
    const existing=await q.one<Stored>(`select ${storedColumns} from regional_point_supply_history where scope_hash=$1 and bucket_start=$2`,[hash,bucket]);
    if(!existing)throw new Error('Missing committed supply observation');
    return {scopeHash:hash,replayed:true,observation:existing};
}

// Internal scheduler entry. The lock is transaction-scoped and cooperative
// across processes using this entry point; existing unique key is final protection.
export async function captureCurrentSupplyIfMissing(db:Db,s:FixedSupplyScope,environment:Environment){
  if(environment!=='production')return 'disabled' as const;
  const hash=supplyScopeHash(s);
  return db.tx(async q=>{
    const locked=await q.one<{locked:boolean}>(
      "select pg_try_advisory_xact_lock(hashtextextended($1,0)) as locked",
      ['regional-supply:'+hash]);
    if(!locked?.locked)return 'busy' as const;
    const present=await q.one<{present:boolean}>(`select exists(
      select 1 from regional_point_supply_history where scope_hash=$1
      and bucket_start=to_timestamp(floor(extract(epoch from statement_timestamp())/$2::int)*$2::int)
    ) as present`,[hash,s.cadenceSeconds]);
    if(!present)throw Error('Missing current supply slot check');
    if(present.present)return 'already_observed' as const;
    const saved=await storeCurrentSupply(q,s,hash,environment);
    return saved.replayed?'already_observed' as const:'captured' as const;
  });
}
export async function summarizeFixedSupply(db:Queryable,s:FixedSupplyScope,from:Date,until:Date,environment:Environment){
  const hash=supplyScopeHash(s),step=s.cadenceSeconds*1000;
  if(!(from instanceof Date)||!(until instanceof Date)||!Number.isFinite(+from)||!Number.isFinite(+until)||
    +from%step!==0||+until%step!==0||+until<=+from||+until-+from>30*86400000)
    throw new Error('Invalid aligned supply history period');
  if(environment!=='production')return null;
  const expected=(+until-+from)/step;
  const row=await db.one<{n:number;observed:number;unavailable:number;zero:number;min:number|null;max:number|null;mean:number|null}>(
    `select count(*)::int n,count(nearby_count)::int observed,
      count(*) filter(where coverage='unavailable')::int unavailable,
      count(*) filter(where nearby_count=0)::int zero,
      min(nearby_count)::int min,max(nearby_count)::int max,avg(nearby_count)::float8 mean
     from regional_point_supply_history
     where scope_hash=$1 and bucket_start>=$2 and bucket_start<$3`,[hash,from,until]);
  if(!row||row.n>expected||row.observed+row.unavailable!==row.n)throw new Error('Invalid history counts');
  // Equal-weight sampled slots, not time-weighted capacity or unique workers over time.
  return {scopeHash:hash,coverage:'partial' as const,expectedBuckets:expected,observedBuckets:row.observed,
    unavailableBuckets:row.unavailable,missingBuckets:expected-row.n,zeroNearbyBuckets:row.zero,
    minNearby:row.min,maxNearby:row.max,meanNearby:row.mean};
}
