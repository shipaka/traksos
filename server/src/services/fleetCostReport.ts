import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden,type AuthUser} from '../http/router.ts';
import {compareFleetCosts,type Evidence,type Period} from '../domain/fleetCostComparison.ts';
import {normalizeFleetCostByDistance} from '../domain/fleetCostDistance.ts';

const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{
  const t=Date.parse(s+'T00:00:00Z');
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s;
});
const uuid=z.string().uuid().refine(s=>s===s.toLowerCase());
const windowSchema=z.object({from:date,toExclusive:date}).strict();
const requestSchema=z.object({
  vehicleIds:z.array(uuid).min(1).max(100).refine(a=>new Set(a).size===a.length),
  periods:z.tuple([windowSchema,windowSchema])
}).strict().superRefine((r,ctx)=>{
  const [a,b]=r.periods;
  const duration=(p:typeof a)=>(Date.parse(p.toExclusive)-Date.parse(p.from))/86400000;
  if(duration(a)<1||duration(a)>366||duration(a)!==duration(b)||a.toExclusive>b.from)
    ctx.addIssue({code:z.ZodIssueCode.custom,path:['periods'],message:'Нужны два непересекающихся равных периода до 366 дней'});
});
const coverage=z.enum(['complete','partial','unavailable']);
const label=z.string().min(1).max(160).refine(s=>s===s.trim());
const evidenceSchema=z.object({
  source:label,operationId:label,payerId:uuid,vehicleId:uuid,category:label,date,
  kind:z.enum(['actual','outstanding']),amountKopecks:z.string().regex(/^(0|-?[1-9]\d{0,29})$/)
}).strict();
const sourceSchema=z.object({
  coverage:z.tuple([z.object({actual:coverage,outstanding:coverage}).strict(),
    z.object({actual:coverage,outstanding:coverage}).strict()]),
  evidence:z.array(evidenceSchema).max(10000)
}).strict();
const distanceSchema=z.array(z.object({
  payerId:uuid,vehicleId:uuid,from:date,toExclusive:date,coverage,
  metres:z.string().regex(/^(0|[1-9]\d{0,29})$/).nullable()
}).strict().refine(r=>r.coverage!=='complete'||r.metres!==null)).max(1000);
export type FleetCostRequest=z.infer<typeof requestSchema>;
export type FleetCostSourceContext=Readonly<{
  payerId:string;vehicleIds:readonly string[];
  periods:readonly [Readonly<{from:string;toExclusive:string}>,Readonly<{from:string;toExclusive:string}>];
}>;
// Adapter is injected by server composition only, never from HTTP. It must
// use the supplied snapshot, reconcile canonical sources and report incomplete
// coverage honestly. No default source, inferred paid status or fallback zero.
export type FleetCostSource=(q:Queryable,context:FleetCostSourceContext)=>Promise<unknown>;

// Like the financial adapter, the optional distance adapter is trusted server
// composition and must prove exact-period coverage; it cannot be HTTP input.
export type FleetDistanceSource=(q:Queryable,context:FleetCostSourceContext)=>Promise<unknown>;
export class FleetCostReport {
  constructor(private db:Db,private source:FleetCostSource,private distanceSource?:FleetDistanceSource){}
  async read(actor:AuthUser,input:unknown){
    if(!uuid.safeParse(actor.id).success||actor.status!=='active'||actor.owner_id||
        !actor.roles.includes('client')||actor.roles.includes('driver'))throw forbidden();
    const parsed=requestSchema.safeParse(input);
    if(!parsed.success)throw bad('validation','Проверьте периоды и машины');
    const request=parsed.data;
    return this.db.tx(async q=>{
      // All authorization, scope and financial reads use one database snapshot.
      // READ ONLY also prevents an accidental mutation in the injected adapter.
      await q.query('set transaction isolation level repeatable read read only');
      const owner=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
        and 'client'=any(roles) and not ('driver'=any(roles)) and owner_id is null
        and deleted_at is null and delete_requested_at is null and admin_preview_until is null`,[actor.id]);
      if(!owner)throw forbidden();
      const vehicles=await q.query<{id:string}>(`select id from vehicles where owner_id=$1
        and id=any($2::uuid[])`,[owner.id,request.vehicleIds]);
      if(vehicles.length!==request.vehicleIds.length)throw forbidden();
      const context:FleetCostSourceContext=Object.freeze({payerId:owner.id,
        vehicleIds:Object.freeze([...request.vehicleIds]),
        periods:Object.freeze([Object.freeze({...request.periods[0]}),Object.freeze({...request.periods[1]})] as const)});
      const raw=sourceSchema.safeParse(await this.source(q,context));
      if(!raw.success)throw Error('Invalid canonical fleet cost evidence');
      const periods:[Period,Period]=[0,1].map(i=>({
        ...request.periods[i],actualCoverage:raw.data.coverage[i].actual,
        outstandingCoverage:raw.data.coverage[i].outstanding
      })) as [Period,Period];
      const evidence:Evidence[]=raw.data.evidence;
      const report=compareFleetCosts({payerId:owner.id,permittedVehicleIds:request.vehicleIds,periods,evidence});
      if(!this.distanceSource)return {...report,distance:null};
      const distance=distanceSchema.safeParse(await this.distanceSource(q,context));
      if(!distance.success)throw Error('Invalid canonical fleet distance evidence');
      return {...report,distance:normalizeFleetCostByDistance(owner.id,report,distance.data)};
    });
  }
}
