import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {forbidden,conflict,type AuthUser} from '../http/router.ts';
import {readConfirmedRepairMaterials} from './fleetConfirmedRepairMaterialRead.ts';
import {reconcileMaterialCohort} from '../domain/fleetRepairMaterialCohort.ts';
import type {InternalRepairScope} from '../domain/fleetInternalRepair.ts';

const uuid=z.string().uuid().refine(v=>v===v.toLowerCase());
const id=z.string().min(1).max(160).refine(v=>v===v.trim());
const ms=z.number().int().safe().nonnegative();
const digest=z.string().regex(/^[0-9a-f]{64}$/);
const selection=z.object({organizationId:uuid,workScopeId:id,vehicleClassId:id,
  period:z.object({fromMs:ms,toMs:ms}).strict()}).strict();
const item=z.object({vehicleId:uuid,repairId:uuid,repairVersion:z.number().int().min(1).max(1000)}).strict();
const grant=z.object({actorId:uuid,sessionDigest:digest,selection,allowedVehicleIds:z.array(uuid).max(5000),
  physicalAuthorityRevision:id,financialAuthorityRevision:id,inventoryRevision:id,sourceRevision:id,policyRevision:id,
  expiresAtMs:ms,minimumSample:z.number().int().min(1).max(5000).optional(),internalRepairs:z.array(item).max(100)}).strict();
type Grant=z.infer<typeof grant>;
type Selection=z.infer<typeof selection>;
type Request=Readonly<{actorId:string;sessionDigest:string;selection:Readonly<Selection>}>;
type Pin=Readonly<{asOfMs:number;sourceRevision:string;policyRevision:string;inventoryRevision:string}>;
type Physical=Awaited<ReturnType<typeof readConfirmedRepairMaterials>>;
export interface MaterialCohortProviders{
  // Independent historical physical and financial authorization, exact full
  // internal inventory and monotonic revisions. Never a token-role fallback.
  authorize(q:Queryable,actor:AuthUser,request:Request):Promise<unknown>;
  admit(request:Request):Promise<boolean>;
  base(q:Queryable,request:Request,pin:Pin):Promise<unknown>;
  authorizeRepair(q:Queryable,actor:AuthUser,request:Request,scope:Readonly<InternalRepairScope>,pin:Pin):Promise<boolean>;
  finance(q:Queryable,request:Request,scope:Readonly<InternalRepairScope>,repairVersion:number,pin:Pin):Promise<unknown>;
}
const changed=():never=>{throw conflict('material_cohort_snapshot_changed');};
const fingerprint=(g:Grant)=>JSON.stringify([g.actorId,g.sessionDigest,g.selection.organizationId,g.selection.workScopeId,
  g.selection.vehicleClassId,g.selection.period.fromMs,g.selection.period.toMs,g.allowedVehicleIds,
  g.physicalAuthorityRevision,g.financialAuthorityRevision,g.inventoryRevision,g.sourceRevision,g.policyRevision,
  g.expiresAtMs,g.minimumSample??null,g.internalRepairs.map(r=>[r.vehicleId,r.repairId,r.repairVersion])]);
const sortedUnique=(a:string[])=>new Set(a).size===a.length&&a.every((v,i)=>i===0||a[i-1]<v);
const key=(r:{vehicleId:string;repairId:string})=>JSON.stringify([r.vehicleId,r.repairId]);
const inventory=z.object({repairs:z.array(z.object({mode:z.enum(['internal','external']),vehicleId:uuid,repairId:id})).max(5000)});
function bounded(q:Queryable):Queryable{
  let calls=0,rows=0;
  const query:Queryable['query']=async<T>(sql:string,params?:unknown[])=>{
    if(++calls>512)throw conflict('material_cohort_snapshot_limit');
    const result=await q.query<T>(sql,params);
    rows+=result.length;if(rows>100000)throw conflict('material_cohort_snapshot_limit');
    return result;
  };
  return {query,async one<T>(sql:string,params?:unknown[]){
    const r=await query<T>(sql,params);return r[0]??null;
  }};
}
async function primary(q:Queryable){
  await q.query('set transaction isolation level repeatable read read only');
  if((await q.one<{standby:boolean}>('select pg_is_in_recovery() as standby'))?.standby!==false)throw forbidden();
}
type CohortEvidence=ReturnType<typeof reconcileMaterialCohort>;
export type MaterialCohortProjectionContext=Readonly<Selection & {
  allowedVehicleIds:readonly string[];asOfMs:number;minimumSample?:number;
}>;
export class FleetRepairMaterialCohortSnapshot{
  constructor(private readonly db:Db,private readonly providers:MaterialCohortProviders,
    private readonly clock:()=>number=Date.now){}
  read(actor:AuthUser,sessionDigest:string,raw:unknown){
    return this.readProjected(actor,sessionDigest,raw,(_context,evidence)=>evidence);
  }
  // Internal trusted projector only. No raw evidence leaves the transaction
  // when the aggregate report supplies the canonical P12-08 projection.
  async readProjected<T>(actor:AuthUser,sessionDigest:string,raw:unknown,
    project:(context:MaterialCohortProjectionContext,evidence:CohortEvidence)=>T){
    const s=selection.safeParse(raw),p=this.providers;
    if(this.db.driver!=='pg'||actor.status!=='active'||!uuid.safeParse(actor.id).success||!digest.safeParse(sessionDigest).success||
      !s.success||!p||!['authorize','admit','base','authorizeRepair','finance'].every(k=>typeof p[k as keyof MaterialCohortProviders]==='function'))throw forbidden();
    let last=-1;
    const now=()=>{const n=this.clock();if(!Number.isSafeInteger(n)||n<0||n<last)return changed();last=n;return n;};
    if(s.data.period.fromMs>=s.data.period.toMs||s.data.period.toMs>now()||
      s.data.period.toMs-s.data.period.fromMs>366*86400000)throw forbidden();
    const request:Request=Object.freeze({actorId:actor.id,sessionDigest,
      selection:Object.freeze({...s.data,period:Object.freeze({...s.data.period})})});
    if(await p.admit(request)!==true)throw forbidden();
    const get=async(q:Queryable)=>{
      const parsed=grant.safeParse(await p.authorize(q,actor,request));
      if(!parsed.success)throw forbidden();
      const g=parsed.data;
      if(g.actorId!==request.actorId||actor.id!==request.actorId||actor.status!=='active'||g.sessionDigest!==request.sessionDigest||
        g.selection.organizationId!==request.selection.organizationId||g.selection.workScopeId!==request.selection.workScopeId||
        g.selection.vehicleClassId!==request.selection.vehicleClassId||g.selection.period.fromMs!==request.selection.period.fromMs||
        g.selection.period.toMs!==request.selection.period.toMs||g.expiresAtMs<=now()||
        !sortedUnique(g.allowedVehicleIds)||!sortedUnique(g.internalRepairs.map(key))||
        new Set(g.internalRepairs.map(r=>r.repairId)).size!==g.internalRepairs.length)throw forbidden();
      const allowed=new Set(g.allowedVehicleIds);
      if(g.internalRepairs.some(r=>!allowed.has(r.vehicleId)))throw forbidden();
      return g;
    };
    const first=await this.db.tx(async rawQ=>{
      await primary(rawQ);const q=bounded(rawQ),initial=await get(q),asOfMs=now();
      if(initial.expiresAtMs<=asOfMs)return changed();
      const pin:Pin=Object.freeze({asOfMs,sourceRevision:initial.sourceRevision,policyRevision:initial.policyRevision,
        inventoryRevision:initial.inventoryRevision});
      const fence=async()=>{if(fingerprint(await get(q))!==fingerprint(initial))return changed();};
      const base=await p.base(q,request,pin),parsed=inventory.safeParse(base);
      if(!parsed.success)return changed();
      const expected=initial.internalRepairs.map(key);
      const actual=parsed.data.repairs.filter(r=>r.mode==='internal').map(key).sort();
      if(JSON.stringify(actual)!==JSON.stringify(expected))return changed();
      const batch:{repairVersion:number;physical:Physical;financial:unknown}[]=[];
      for(const r of initial.internalRepairs){
        const scope=Object.freeze({organizationId:request.selection.organizationId,vehicleId:r.vehicleId,repairId:r.repairId});
        const permit=async()=>{
          if(initial.expiresAtMs<=now()||actor.id!==request.actorId||actor.status!=='active'||
            await p.authorizeRepair(q,actor,request,scope,pin)!==true)throw forbidden();
        };
        const physical=await readConfirmedRepairMaterials(q,actor,scope,asOfMs,permit);
        if(physical.repairVersion!==r.repairVersion)return changed();
        await permit();
        const financial=await p.finance(q,request,scope,r.repairVersion,pin);
        await permit();
        batch.push({repairVersion:r.repairVersion,physical,financial});
      }
      const result=reconcileMaterialCohort({...request.selection,asOfMs,allowedVehicleIds:initial.allowedVehicleIds,
        sourceRevision:initial.sourceRevision,policyRevision:initial.policyRevision},base,batch);
      const projected=project(Object.freeze({...request.selection,asOfMs,
        allowedVehicleIds:Object.freeze([...initial.allowedVehicleIds]),minimumSample:initial.minimumSample}),result);
      await fence();return {initial,result:projected};
    });
    const fresh=await this.db.tx(async rawQ=>{
      await primary(rawQ);return get(bounded(rawQ));
    });
    if(fingerprint(fresh)!==fingerprint(first.initial)||fresh.expiresAtMs<=now()||
      actor.id!==request.actorId||actor.status!=='active')return changed();
    return first.result;
  }
}
