import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,forbidden,notFound} from '../http/router.ts';
import {assertRegionalTariff} from '../domain/regionalCoverage.ts';
import {readRegionalDemandAdminReport} from './regionalDemandAdminReport.ts';
import {captureCurrentSupplyIfMissing,supplyScopeHash,type FixedSupplyScope} from './regionalPointSupplyHistory.ts';

const id=z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const positive=z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const entry=z.object({
  scopeId:id,
  pointId:id,
  region:z.enum(['spb','lo']),
  zone:z.string().min(1).max(20),
  cadenceSeconds:z.union([z.literal(300),z.literal(600),z.literal(900),z.literal(1800),z.literal(3600)]),
  point:z.object({service:z.enum(['electric','air','autonomy','tyre','hydraulics','diag','tow']),
    lat:z.number().finite().min(-90).max(90),lng:z.number().finite().min(-180).max(180),
    brand:z.string().min(1).max(100).nullable(),groupTrip:z.boolean(),cargo:z.string().min(1).max(100).nullable()}).strict(),
  policy:z.object({radiusKm:z.number().finite().gt(0).max(1000),maxLocationAgeMs:positive.max(86400000),
    cashDebtLimit:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)}).strict(),
  review:z.object({minRecordedAbsences:positive.max(5000),minObservedBuckets:positive.max(8640),
    minZeroNearbyBuckets:positive.max(8640)}).strict(),
}).strict();
type Configured=z.infer<typeof entry>;
type Environment='production'|'sandbox'|'unknown';

// The caller must supply trusted deployment configuration, never request data.
// No approved values/defaults are embedded; no route or scheduler is installed.
export function createRegionalDemandScopeRegistry(db:Db,enabled:boolean,environment:Environment,configuration:unknown){
  const active=enabled===true&&environment==='production';
  const byId=new Map<string,Configured>();
  if(active){
    const entries=z.array(entry).min(1).max(32).parse(configuration);
    const hashes=new Set<string>();
    for(const e of entries){
      if(byId.has(e.scopeId)||e.review.minZeroNearbyBuckets>e.review.minObservedBuckets||
        e.review.minObservedBuckets>30*86400/e.cadenceSeconds)
        throw new Error('Invalid configured regional scope or review threshold');
      // Existing pilot bounds only: coarse consistency, not geographic proof.
      assertRegionalTariff({service:e.point.service,regionId:e.region,zoneId:e.zone,lat:e.point.lat,lng:e.point.lng},true);
      const hash=supplyScopeHash(e);
      if(hashes.has(hash))throw new Error('Duplicate configured observation scope');
      hashes.add(hash);
      byId.set(e.scopeId,e); // Zod parsed copy, no external mutable reference.
    }
  }
  async function authorize(actorId:string){
    if(!active)throw forbidden();
    const actor=await db.one<{ok:boolean}>(`select exists(select 1 from users
      where id=$1 and status='active' and deleted_at is null and 'admin'=any(roles) and admin_preview_until is null) as ok`,[actorId]);
    if(!actor?.ok)throw forbidden();
  }
  const publicScope=(e:Configured)=>({scopeId:e.scopeId,pointId:e.pointId,region:e.region,zone:e.zone,
    service:e.point.service,brand:e.point.brand,groupTrip:e.point.groupTrip,cargo:e.point.cargo,
    radiusKm:e.policy.radiusKm,maxLocationAgeMs:e.policy.maxLocationAgeMs,cashDebtLimit:e.policy.cashDebtLimit,
    cadenceSeconds:e.cadenceSeconds,review:{...e.review},scopeHash:supplyScopeHash(e)});
  let captureRunning=false;
  type CaptureStatus='captured'|'already_observed'|'busy'|'disabled'|'failed';
  type TickResult={status:'completed'|'disabled'|'busy';scopes:{scopeId:string;status:CaptureStatus}[]};
  return {
    // Internal only: never registered as an HTTP action. The host may call this
    // periodically after explicit production activation; no timer is started here.
    async captureTick():Promise<TickResult>{
      if(!active)return {status:'disabled',scopes:[]};
      if(captureRunning)return {status:'busy',scopes:[]};
      captureRunning=true;
      const scopes:TickResult['scopes']=[];
      try{
        // Bounded by the validated registry (at most 32); sequential to avoid
        // consuming all DB pool connections. Failure cannot erase other slots.
        for(const e of byId.values()){
          try{
            scopes.push({scopeId:e.scopeId,status:await captureCurrentSupplyIfMissing(db,e,environment)});
          }catch{
            scopes.push({scopeId:e.scopeId,status:'failed'});
          }
        }
        return {status:'completed',scopes};
      }finally{captureRunning=false;}
    },
    async list(actorId:string){
      await authorize(actorId);
      return [...byId.values()].map(publicScope);
    },
    async read(actorId:string,scopeId:string,from:Date,until:Date){
      await authorize(actorId);
      if(!id.safeParse(scopeId).success)throw bad('invalid_scope','Некорректный идентификатор области');
      const e=byId.get(scopeId);
      if(!e)throw notFound();
      const step=e.cadenceSeconds*1000;
      if(!(from instanceof Date)||!(until instanceof Date)||!Number.isFinite(+from)||!Number.isFinite(+until)||
        +from%step!==0||+until%step!==0||+until<=+from||+until-+from>30*86400000)
        throw bad('invalid_report_period','Период до 30 суток, границы кратны интервалу наблюдений');
      // Existing report independently rechecks admin ACL in its read snapshot.
      return {...await readRegionalDemandAdminReport(db,actorId,e as FixedSupplyScope,from,until,e.review,environment),
        configuration:publicScope(e)};
    },
  };
}
