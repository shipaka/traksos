import type {Db} from "../db/index.ts";
import type {SharedAnalyticsReadBudget} from "./ltvPublishedReleaseStore.ts";
import {ltvPilotIdentity,validLtvPilotRun} from "./ltvStaffPilotReadiness.ts";
const actorLimit=30,globalLimit=80;
/** Durable lifetime budget for ONE disposable run, not the production
 * cross-report policy. Serialized by its single locked marker row.
 * No refund/retry of a committed charge and no in-memory fallback. */
export class LtvStaffPilotBudget implements SharedAnalyticsReadBudget{
 constructor(private db:Db,private runId:string){}
 async reserve(actorId:string):Promise<boolean>{
  if(this.db.driver!=="pg"||!validLtvPilotRun(this.runId)||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(actorId))return false;
  try{
   return await this.db.tx(async q=>{
    await q.query("set transaction isolation level read committed");
    await q.query("set local statement_timeout = '2s'");
    await q.query("set local lock_timeout = '1s'");
    if(!await ltvPilotIdentity(q))return false;
    const run=await q.one<{used:number}>(`select global_used as used
     from ltv_security.staff_pilot_run where singleton and run_id=$1 and enabled
      and expires_at>clock_timestamp() and expires_at<=clock_timestamp()+interval '1 hour' for update`,[this.runId]);
    if(!run||!Number.isInteger(run.used)||run.used<0||run.used>=globalLimit)return false;
    const a=await q.one<{used:number}>(`select used from ltv_security.staff_pilot_actor_budget
     where run_id=$1 and actor_id=$2`,[this.runId,actorId]);
    if(a&&(!Number.isInteger(a.used)||a.used<1||a.used>=actorLimit))return false;
    const next=await q.query<{used:number}>(`insert into ltv_security.staff_pilot_actor_budget(run_id,actor_id,used)
     values($1,$2,1) on conflict(run_id,actor_id) do update set used=staff_pilot_actor_budget.used+1
     returning used`,[this.runId,actorId]);
    if(next.length!==1||next[0].used!==(a?.used??0)+1)throw Error("pilot budget changed");
    const global=await q.query<{used:number}>(`update ltv_security.staff_pilot_run
     set global_used=global_used+1 where singleton and run_id=$1 and enabled
     and expires_at>clock_timestamp() and global_used=$2 returning global_used as used`,[this.runId,run.used]);
    if(global.length!==1||global[0].used!==run.used+1)throw Error("pilot budget changed");
    return true;
   });
  }catch{return false;}
 }
}
