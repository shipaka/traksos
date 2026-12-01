import type {buildFleetOwnerOperatingOverview} from '../domain/fleetOwnerOperatingOverview.ts';
import type {buildComponentPlanningQueue} from '../domain/componentPlanningQueue.ts';
import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import {buildFleetTechnicalWorkspace,type WorkspaceInput,type WorkspaceAudience} from '../domain/fleetTechnicalWorkspace.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const period=z.object({fromMs:z.number().int().safe().nonnegative(),toMs:z.number().int().safe().positive()}).strict()
  .refine(p=>p.toMs>p.fromMs&&p.toMs-p.fromMs<=366*86400000);
const request=z.object({organizationId:id,audience:z.enum(['mechanic','owner']),period:period.nullable()}).strict();
export type TechnicalWorkspaceRequest=z.infer<typeof request>;
// Source must derive the actual audience from current #345 membership.
// Requested audience is not a permission. Mechanic only sees explicitly
// granted vehicles and their technical defects; no org-wide stock, money,
// procurement or historical fleet exposure. Owner sections also require
// separate aggregate grants. All sections share a single DB snapshot and
// asOfMs; unavailable data is null, partial data complete:false.
export interface FleetTechnicalWorkspaceSource{
  read(q:Queryable,actor:AuthUser,request:TechnicalWorkspaceRequest,asOfMs:number):Promise<{
    authorizedAudience:WorkspaceAudience;snapshot:WorkspaceInput;planning?:ReturnType<typeof buildComponentPlanningQueue>|null;ownerOverview?:ReturnType<typeof buildFleetOwnerOperatingOverview>|null}>;
}
export class FleetTechnicalWorkspaceReport{
  constructor(private readonly db:Db,private readonly source?:FleetTechnicalWorkspaceSource,private readonly clock:()=>number=Date.now){}
  async read(actor:AuthUser,input:unknown){
    if(!this.source||actor.status!=='active'||!id.safeParse(actor.id).success)throw forbidden();
    const p=request.safeParse(input),now=this.clock();
    if(!p.success||!Number.isSafeInteger(now)||now<0)throw bad('invalid_technical_workspace_request');
    const req=p.data;
    if((req.audience==='mechanic'&&req.period!==null)||(req.period!==null&&req.period.toMs>now))
      throw bad('invalid_technical_workspace_period');
    const source=this.source;
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      const result=await source.read(q,actor,req,now),s=result.snapshot;
      if(result.authorizedAudience!==req.audience||s.audience!==req.audience||s.organizationId!==req.organizationId)throw forbidden();
      if(s.asOfMs!==now||(s.readiness!==null&&(!req.period||s.readiness.period.fromMs!==req.period.fromMs||s.readiness.period.toMs!==req.period.toMs)))
        throw conflict('invalid_technical_workspace_snapshot');
      try{
        const summary=buildFleetTechnicalWorkspace(s),p=result.planning;
        if(p&&(p.organizationId!==req.organizationId||p.audience!==req.audience||p.asOfMs!==now))throw new Error('planning_scope');
        const o=result.ownerOverview;
        if(req.audience!=='owner'&&o!==undefined)throw new Error('owner_overview_scope');
        if(o&&(o.organizationId!==req.organizationId||o.asOfMs!==now||JSON.stringify(o.period)!==JSON.stringify(req.period)||
          (o.downtime&&(!summary.readiness||o.downtime.confirmedDownMs!==summary.readiness.downMs))))throw new Error('owner_overview_scope');
        return {...summary,...(p===undefined?{}:{planning:p}),...(o===undefined?{}:{ownerOverview:o})};
      }
      catch{throw conflict('invalid_technical_workspace_snapshot');}
    });
  }
}
