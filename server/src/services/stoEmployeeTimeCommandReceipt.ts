import { z } from 'zod';
import { sha256 } from '../util.ts';
import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden} from '../http/router.ts';
import {parseStoTimeCommand,stoTimeCommandKey,exactStoTimeStored,type StoTimeStored,
  type StoTimeActor,type StoTimeAuthority} from './stoEmployeeWorkTimeStore.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const lookupSchema=z.object({stationId:id,employeeId:id,bookingId:id,requestId:id,
  fingerprint:z.string().regex(/^[0-9a-f]{64}$/)}).strict();
export type StoTimeReceiptLookup=z.infer<typeof lookupSchema>;
export function parseStoTimeReceiptLookup(raw:unknown):StoTimeReceiptLookup{
  const result=lookupSchema.safeParse(raw);
  if(!result.success)throw bad('sto_time_receipt_lookup');
  return result.data;
}
/** Separate policy for querying a receipt, including absent/mismatched IDs.
 * Must validate current exact actor, owner/employee, assignment and irreversible
 * epoch in the same transaction, before lookup and again before return.
 * Read capability and the original command's old grant are insufficient. */
export interface StoTimeReceiptPolicy{
  allowReceipt(q:Queryable,input:{actor:StoTimeActor;lookup:StoTimeReceiptLookup}):Promise<boolean>;
}
const time=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=8640000000000000;
export class StoEmployeeTimeCommandReceipt{
  constructor(private db:Db,private authority:StoTimeAuthority,private policy:StoTimeReceiptPolicy){
    if(db.driver!=='pg'||typeof authority?.authorize!=='function'||typeof policy?.allowReceipt!=='function')
      throw Error('STO time receipt dependencies unavailable');
  }
  async lookup(actor:StoTimeActor,raw:unknown){
    const lookup=parseStoTimeReceiptLookup(raw);
    if(!id.safeParse(actor?.user?.id).success||actor.user.status!=='active'||
      !/^[0-9a-f]{64}$/.test(actor.sessionId))throw forbidden();
    return this.db.tx(async q=>{
      await q.query('select pg_advisory_xact_lock(hashtextextended($1, 0))',
        ['sto-time:'+lookup.stationId+':'+lookup.employeeId]);
      const live=async()=>{
        const row=await q.one<{status:string}>(`select b.status from service_centers sc
          join service_bookings b on b.center_id=sc.id
          join users owner on owner.id=sc.owner_id
          join users a on a.id=$3 join users employee on employee.id=$4
          join sessions s on s.user_id=a.id and s.token_hash=$5
          where sc.id=$1 and b.id=$2 and s.expires_at>clock_timestamp()
          and (a.id=employee.id or (a.id=owner.id and 'service'=any(a.roles)))
          and owner.status='active' and owner.deleted_at is null and owner.delete_requested_at is null and owner.admin_preview_until is null
          and a.status='active' and a.deleted_at is null and a.delete_requested_at is null and a.admin_preview_until is null
          and employee.status='active' and employee.deleted_at is null and employee.delete_requested_at is null and employee.admin_preview_until is null
          for share of sc,b,owner,a,employee,s`,
          [lookup.stationId,lookup.bookingId,actor.user.id,lookup.employeeId,actor.sessionId]);
        if(!row||await this.policy.allowReceipt(q,{actor,lookup})!==true)throw forbidden();
        return row.status;
      };
      const bookingStatus=await live();
      const row=await q.one<StoTimeStored>(`select revision,event,command from sto_employee_work_time_events
        where station_id=$1 and employee_id=$2 and request_id=$3`,
        [lookup.stationId,lookup.employeeId,lookup.requestId]);
      // Do not distinguish foreign actor/booking/fingerprint from absent.
      const unknown={requestId:lookup.requestId,state:'unconfirmed' as const};
      let receipt:{requestId:string;state:'confirmed';revision:number;recordedAtMs:number}|null=null;
      if(row){
        const c=parseStoTimeCommand(row.command);
        if(c.stationId===lookup.stationId&&c.employeeId===lookup.employeeId&&
            c.bookingId===lookup.bookingId&&c.requestId===lookup.requestId&&
            sha256(stoTimeCommandKey(c))===lookup.fingerprint&&
            exactStoTimeStored(row,c,actor.user.id)&&time(row.event.recordedAtMs)){
          const clock=await q.one<{ms:string}>(`select floor(extract(epoch from clock_timestamp())*1000)::bigint::text as ms`);
          const now=Number(clock?.ms);
          if(!clock||typeof clock.ms!=='string'||!/^\d+$/.test(clock.ms)||!time(now)||
            row.event.recordedAtMs>now)throw Error('invalid receipt clock');
          if(await this.authority.authorize(q,{actor,command:c,bookingStatus,mode:'replay',recordedAtMs:now})!==true)
            throw forbidden();
          receipt={requestId:lookup.requestId,state:'confirmed',revision:row.revision,recordedAtMs:row.event.recordedAtMs};
        }
      }
      const finalStatus=await live();
      if(finalStatus!==bookingStatus)throw forbidden();
      // Current read/replay grant must remain valid even after the policy check.
      if(receipt&&row){
        const clock=await q.one<{ms:string}>(`select floor(extract(epoch from clock_timestamp())*1000)::bigint::text as ms`);
        const now=Number(clock?.ms);
        if(!clock||typeof clock.ms!=='string'||!/^\d+$/.test(clock.ms)||!time(now)||now<receipt.recordedAtMs||
          await this.authority.authorize(q,{actor,command:parseStoTimeCommand(row.command),bookingStatus:finalStatus,
            mode:'replay',recordedAtMs:now})!==true)throw forbidden();
      }
      return receipt??unknown;
    });
  }
}
