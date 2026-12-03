import type {Db,Queryable} from "../db/index.ts";
export const LTV_STAFF_PILOT_DB="traksos_ltv_staff_http_test";
export type LtvStaffPilotOptions=Readonly<{runId:string}>;
export const validLtvPilotRun=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{32}$/.test(v);
export const ltvPilotScope=(runId:string)=>"pilot:"+runId;
export const ltvPilotRelease=(runId:string)=>"pilot-release:"+runId;
const identitySql=`select current_database()=$1 and not pg_is_in_recovery() as ok`;
const markerSql=`select count(*)=1 and coalesce(bool_and(enabled and expires_at>clock_timestamp()
 and expires_at<=clock_timestamp()+interval '1 hour'),false) as ok
 from ltv_security.staff_pilot_run where singleton and run_id=$1`;
export async function ltvPilotIdentity(q:Queryable):Promise<boolean>{
 const rows=await q.query<{ok:unknown}>(identitySql,[LTV_STAFF_PILOT_DB]);
 return rows.length===1&&rows[0].ok===true;
}
/** Only the dedicated local fixture DB and explicit short-lived run qualify.
 * Not a production release attestation. No writes or automatic schema setup. */
export async function ltvStaffPilotReady(db:Db,runId:string):Promise<boolean>{
 if(db.driver!=="pg"||!validLtvPilotRun(runId))return false;
 try{
  return await db.tx(async q=>{
   await q.query("set transaction isolation level repeatable read, read only");
   await q.query("set local statement_timeout = '2s'");
   if(!await ltvPilotIdentity(q))return false;
   const rows=await q.query<{ok:unknown}>(markerSql,[runId]);
   return rows.length===1&&rows[0].ok===true;
  });
 }catch{return false;}
}
