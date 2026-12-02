import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {forbidden,conflict,type AuthUser} from '../http/router.ts';
import type {InternalRepairScope} from '../domain/fleetInternalRepair.ts';
import {readConfirmedRepairMaterials} from './fleetConfirmedRepairMaterialRead.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const scopeSchema=z.object({organizationId:id,vehicleId:id,repairId:id}).strict();
const digest=z.string().regex(/^[0-9a-f]{64}$/);
const revision=z.string().min(1).max(160).refine(v=>v===v.trim());
const stamp=z.object({actorId:id,sessionDigest:digest,scope:scopeSchema,
  authorityRevision:revision,evidenceRevision:revision,expiresAtMs:z.number().int().safe().nonnegative()}).strict();
type Stamp=z.infer<typeof stamp>;
export type MaterialSnapshotContext=Readonly<{actorId:string;sessionDigest:string;scope:Readonly<InternalRepairScope>}>;
export type MaterialSnapshotAuthority=(q:Queryable,actor:AuthUser,context:MaterialSnapshotContext)=>Promise<unknown>;
// Must be durable across workers and enforce actor + global admission;
// never implement as an unconditional true in production.
export type MaterialSnapshotBudget=(context:MaterialSnapshotContext)=>Promise<boolean>;
type Physical=Awaited<ReturnType<typeof readConfirmedRepairMaterials>>;
export interface MaterialSnapshotProjection<P,T>{
  prepare(q:Queryable,context:MaterialSnapshotContext,asOfMs:number):Promise<P>;
  project(q:Queryable,context:MaterialSnapshotContext,asOfMs:number,physical:Physical,pin:P):Promise<T>;
  recheck(q:Queryable,context:MaterialSnapshotContext,pin:P):Promise<void>;
  assertCurrent(pin:P):void;
}
const changed=():never=>{throw conflict('confirmed_material_snapshot_changed');};
const fingerprint=(s:Stamp)=>JSON.stringify([s.actorId,s.sessionDigest,s.scope.organizationId,s.scope.vehicleId,
  s.scope.repairId,s.authorityRevision,s.evidenceRevision,s.expiresAtMs]);
const sameScope=(a:InternalRepairScope,b:InternalRepairScope)=>a.organizationId===b.organizationId&&
  a.vehicleId===b.vehicleId&&a.repairId===b.repairId;
const readLimit=34,rowLimit=50000;
function bounded(q:Queryable):Queryable{
  let calls=0,rows=0;
  const charge=(n:number)=>{rows+=n;if(rows>rowLimit)throw conflict('confirmed_material_snapshot_limit');};
  const query:Queryable['query']=async<T>(sql:string,params?:unknown[])=>{
    if(++calls>readLimit)throw conflict('confirmed_material_snapshot_limit');
    const result=await q.query<T>(sql,params);charge(result.length);return result;
  };
  return {query,async one<T>(sql:string,params?:unknown[]){
    const result=await query<T>(sql,params);return result[0]??null;
  }};
}
async function primarySnapshot(q:Queryable){
  await q.query('set transaction isolation level repeatable read read only');
  const node=await q.one<{standby:boolean}>('select pg_is_in_recovery() as standby');
  if(node?.standby!==false)throw forbidden();
}
export class FleetConfirmedRepairMaterialSnapshot{
  constructor(private readonly db:Db,private readonly authority:MaterialSnapshotAuthority,
    private readonly budget:MaterialSnapshotBudget,private readonly clock:()=>number=Date.now){}
  private now(){
    const n=this.clock();if(!Number.isSafeInteger(n)||n<0)return changed();return n;
  }
  read(actor:AuthUser,sessionDigest:string,input:unknown){
    return this.readProjected(actor,sessionDigest,input,{
      async prepare(){return null;},
      async project(_q,_context,_asOf,physical){return physical;},
      async recheck(){},assertCurrent(){}
    });
  }
  // Internal trusted composition only; never expose callbacks to a client.
  async readProjected<P,T>(actor:AuthUser,sessionDigest:string,input:unknown,projection:MaterialSnapshotProjection<P,T>){
    const s=scopeSchema.safeParse(input);
    if(this.db.driver!=='pg'||actor.status!=='active'||!id.safeParse(actor.id).success||
      !digest.safeParse(sessionDigest).success||!s.success||typeof this.authority!=='function'||
      typeof this.budget!=='function')throw forbidden();
    const context:MaterialSnapshotContext=Object.freeze({actorId:actor.id,sessionDigest,scope:Object.freeze({...s.data})});
    if(await this.budget(context)!==true)throw forbidden();
    const get=async(q:Queryable)=>{
      const parsed=stamp.safeParse(await this.authority(q,actor,context)),now=this.now();
      if(!parsed.success||actor.id!==context.actorId||actor.status!=='active'||
        parsed.data.actorId!==context.actorId||parsed.data.sessionDigest!==context.sessionDigest||
        !sameScope(parsed.data.scope,context.scope)||parsed.data.expiresAtMs<=now)throw forbidden();
      return parsed.data;
    };
    const first=await this.db.tx(async q=>{
      await primarySnapshot(q);
      const initial=await get(q),asOfMs=this.now();
      const limited=bounded(q);
      const pin=await projection.prepare(limited,context,asOfMs);
      const physical=await readConfirmedRepairMaterials(limited,actor,context.scope,asOfMs,async()=>{
        if(fingerprint(await get(q))!==fingerprint(initial))return changed();
      });
      const result=await projection.project(limited,context,asOfMs,physical,pin);
      await projection.recheck(limited,context,pin);
      return {initial,result,pin};
    });
    const fresh=await this.db.tx(async q=>{
      await primarySnapshot(q);
      const current=await get(q);
      if(fingerprint(current)!==fingerprint(first.initial))return changed();
      await projection.recheck(bounded(q),context,first.pin);
      return current;
    });
    if(fingerprint(fresh)!==fingerprint(first.initial)||fresh.expiresAtMs<=this.now())return changed();
    projection.assertCurrent(first.pin);
    return first.result;
  }
}
