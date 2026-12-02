import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import {forbidden,conflict,type AuthUser} from '../http/router.ts';
import {FleetConfirmedRepairMaterialSnapshot,type MaterialSnapshotContext} from './fleetConfirmedRepairMaterialSnapshot.ts';
import {projectReconciledMaterialValuation} from '../domain/fleetRepairMaterialValuation.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const key=z.string().min(1).max(160).refine(v=>v===v.trim());
const ms=z.number().int().safe().nonnegative();
const scope=z.object({organizationId:id,vehicleId:id,repairId:id}).strict();
const grant=z.object({actorId:id,sessionDigest:z.string().regex(/^[0-9a-f]{64}$/),scope,
  authorityRevision:key,repairVersion:z.number().int().min(1).max(1000),
  sourceRevision:key,policyRevision:key,expiresAtMs:ms}).strict();
type Grant=z.infer<typeof grant>;
export type MaterialFinancialAuthority=(q:Queryable,actor:AuthUser,context:MaterialSnapshotContext)=>Promise<unknown>;
export type MaterialFinancialSource=(q:Queryable,context:MaterialSnapshotContext,
  pinned:Readonly<{repairVersion:number;sourceRevision:string;policyRevision:string;asOfMs:number}>)=>Promise<unknown>;
const changed=():never=>{throw conflict('material_financial_snapshot_changed');};
const fingerprint=(g:Grant)=>JSON.stringify([g.actorId,g.sessionDigest,g.scope.organizationId,g.scope.vehicleId,
  g.scope.repairId,g.authorityRevision,g.repairVersion,g.sourceRevision,g.policyRevision,g.expiresAtMs]);

// Internal analytics adapter; no new endpoint, ledger or implicit grant.
// The financial authority must be independent of the physical stock grant.
export class FleetRepairMaterialFinancialSnapshot{
  constructor(private readonly snapshots:FleetConfirmedRepairMaterialSnapshot,
    private readonly authority:MaterialFinancialAuthority,private readonly source:MaterialFinancialSource,
    private readonly clock:()=>number=Date.now){}
  read(actor:AuthUser,sessionDigest:string,input:unknown){
    if(typeof this.authority!=='function'||typeof this.source!=='function')throw forbidden();
    let last=-1;
    const now=()=>{
      const n=this.clock();
      if(!Number.isSafeInteger(n)||n<0||n<last)return changed();
      last=n;return n;
    };
    const assertCurrent=(g:Grant)=>{
      if(g.expiresAtMs<=now()||actor.id!==g.actorId||actor.status!=='active')return changed();
    };
    const get=async(q:Queryable,c:MaterialSnapshotContext)=>{
      const p=grant.safeParse(await this.authority(q,actor,c));
      if(!p.success||p.data.actorId!==c.actorId||p.data.sessionDigest!==c.sessionDigest||
        p.data.scope.organizationId!==c.scope.organizationId||p.data.scope.vehicleId!==c.scope.vehicleId||
        p.data.scope.repairId!==c.scope.repairId)throw forbidden();
      assertCurrent(p.data);return p.data;
    };
    return this.snapshots.readProjected(actor,sessionDigest,input,{
      prepare:async(q,c,asOfMs)=>{
        const g=await get(q,c);
        if(g.expiresAtMs<=asOfMs)return changed();
        return g;
      },
      project:async(q,c,asOfMs,physical,pin)=>{
        if(pin.repairVersion!==physical.repairVersion||
          fingerprint(await get(q,c))!==fingerprint(pin))return changed();
        const pinned=Object.freeze({repairVersion:pin.repairVersion,sourceRevision:pin.sourceRevision,
          policyRevision:pin.policyRevision,asOfMs});
        const raw=await this.source(q,c,pinned);
        return projectReconciledMaterialValuation({scope:c.scope,...pinned},physical,raw);
      },
      recheck:async(q,c,pin)=>{
        if(fingerprint(await get(q,c))!==fingerprint(pin))return changed();
      },
      assertCurrent
    });
  }
}
