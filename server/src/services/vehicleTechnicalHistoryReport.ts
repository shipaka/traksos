import {readVehicleHistoryPostingDetails} from './vehicleHistoryPostingDetails.ts';
import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import {buildVehicleTechnicalHistory,type TechnicalHistoryInput} from '../domain/vehicleTechnicalHistory.ts';
const id=z.string().uuid().transform(v=>v.toLowerCase()),ms=z.number().int().safe().nonnegative().max(8640000000000000);
const request=z.object({organizationId:id,vehicleId:id,fromMs:ms,toMs:ms}).strict()
  .refine(r=>r.toMs>r.fromMs&&r.toMs-r.fromMs<=366*86400000);
export type VehicleTechnicalHistoryRequest=z.infer<typeof request>;
export interface VehicleTechnicalHistorySource{
  /** Exact historical rights to all supplied records, confirmed canonical
   * repair aliases/cycles and individual financial postings. Current owner
   * alone is insufficient; never accept source evidence from request JSON.
   * For cross-register aliases, reject unresolved duplicate representations
   * of the same actual repair; only distinct canonical work records allowed.
   */
  readAuthorized(q:Queryable,actor:AuthUser,request:VehicleTechnicalHistoryRequest,asOfMs:number):Promise<TechnicalHistoryInput|null>;
  verifyCurrent(q:Queryable,actor:AuthUser,request:VehicleTechnicalHistoryRequest,input:TechnicalHistoryInput):Promise<boolean>;
}
export class VehicleTechnicalHistoryReport{
  constructor(private readonly db:Db,private readonly source?:VehicleTechnicalHistorySource,private readonly clock:()=>number=Date.now,private readonly readPostingDetails=false){}
  async read(actor:AuthUser,input:unknown){
    if(!this.source||this.db.driver!=='pg'||actor.status!=='active'||actor.owner_id!==null||
      !actor.roles.includes('client')||actor.roles.includes('driver')||!id.safeParse(actor.id).success)throw forbidden();
    const p=request.safeParse(input),now=this.clock();
    if(!p.success||!Number.isSafeInteger(now)||p.data.toMs>now)throw bad('invalid_vehicle_technical_history_period');
    const req=p.data,source=this.source;
    return this.db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      const owner=await q.one<{id:string}>(`select u.id from users u join vehicles v on v.owner_id=u.id
        where u.id=$1 and v.id=$2 and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
          and u.admin_preview_until is null and u.owner_id is null and 'client'=any(u.roles) and not ('driver'=any(u.roles))`,[actor.id,req.vehicleId]);
      if(!owner)throw forbidden();
      const snapshot=await source.readAuthorized(q,actor,req,now);
      if(!snapshot)return {status:'unavailable' as const,report:null};
      if(snapshot.scope.organizationId!==req.organizationId||snapshot.scope.vehicleId!==req.vehicleId||
        snapshot.payerId!==owner.id||snapshot.asOfMs!==now||snapshot.fromMs!==req.fromMs||snapshot.toMs!==req.toMs)throw forbidden();
      if(await source.verifyCurrent(q,actor,req,snapshot)!==true)return {status:'unavailable' as const,report:null};
      try{
        const report=buildVehicleTechnicalHistory(snapshot);
        if(!this.readPostingDetails)return {status:'available' as const,report};
        const postingDetails=await readVehicleHistoryPostingDetails(q,report,owner.id);
        return {status:'available' as const,report:{...report,postingDetails}};
      }
      catch{throw conflict('invalid_vehicle_technical_history');}
    });
  }
}
