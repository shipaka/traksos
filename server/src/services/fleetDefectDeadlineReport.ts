import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import {buildFleetDefectDeadlineCalendar,type DefectDeadlineInput} from '../domain/fleetDefectDeadlineCalendar.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase());
const requestSchema=z.object({organizationId:id,audience:z.enum(['owner','mechanic']),from:z.string().length(10),to:z.string().length(10)}).strict();
type Scope=Pick<z.infer<typeof requestSchema>,'organizationId'|'audience'>;
const proofSchema=z.object({actorId:id,organizationId:id,audience:z.enum(['owner','mechanic']),scopeStamp:z.string().regex(/^[A-Za-z0-9_:-]{1,160}$/)}).strict();
// Structural subset of #342 FleetTechnicalWorkspaceSource. Full canonical
// snapshot only, never the truncated workspace queue.
export interface DefectDeadlineSource {
  read(q:Queryable,actor:AuthUser,request:Scope&{period:null},asOfMs:number):Promise<{
    authorizedAudience:Scope['audience'];snapshot:DefectDeadlineInput}>;
}
// Live account, membership, vehicle and independent defect-read grants.
// Stamp must bind all effective grant generations; no default provider.
export interface DefectDeadlineAuthority {
  read(q:Queryable,actor:AuthUser,scope:Scope):Promise<unknown>;
}
async function proof(q:Queryable,authority:DefectDeadlineAuthority,actor:AuthUser,scope:Scope){
  const p=proofSchema.safeParse(await authority.read(q,actor,scope));
  if(!p.success||p.data.actorId!==actor.id||p.data.organizationId!==scope.organizationId||
    p.data.audience!==scope.audience)throw forbidden();
  return p.data.scopeStamp;
}
export class FleetDefectDeadlineReport {
  constructor(private readonly db:Db,private readonly source?:DefectDeadlineSource,
    private readonly authority?:DefectDeadlineAuthority,private readonly clock:()=>number=Date.now){}
  async read(rawActor:AuthUser,input:unknown){
    if(this.db.driver!=='pg'||!this.source||!this.authority||rawActor.status!=='active'||!id.safeParse(rawActor.id).success)throw forbidden();
    const actor={...rawActor,id:id.parse(rawActor.id)},p=requestSchema.safeParse(input),now=this.clock();
    if(!p.success||!Number.isSafeInteger(now)||now<0||now>8640000000000000)throw bad('invalid_defect_deadline_request');
    const req=p.data,scope={organizationId:req.organizationId,audience:req.audience};
    try{buildFleetDefectDeadlineCalendar({...scope,asOfMs:now,vehicles:null,defects:null},req.from,req.to);}
    catch{throw bad('invalid_defect_deadline_range');}
    const source=this.source,authority=this.authority;
    const first=await this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      const stamp=await proof(q,authority,actor,scope);
      const result=await source.read(q,actor,{...scope,period:null},now),s=result.snapshot;
      if(result.authorizedAudience!==scope.audience||s.audience!==scope.audience||s.organizationId!==scope.organizationId)throw forbidden();
      if(s.asOfMs!==now)throw conflict('invalid_defect_deadline_snapshot');
      try{return {stamp,report:buildFleetDefectDeadlineCalendar(s,req.from,req.to)};}
      catch{throw conflict('invalid_defect_deadline_snapshot');}
    });
    // Fresh transaction, not the historical snapshot. Host must separately
    // verify live session and account for race through HTTP disclosure.
    const final=await this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      return proof(q,authority,actor,scope);
    });
    if(final!==first.stamp)throw forbidden();
    return first.report;
  }
}
