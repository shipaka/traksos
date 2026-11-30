import type {Db} from '../db/index.ts';
import {parseSupportDiagnosticContext,type SupportDiagnosticContext} from '../domain/supportDiagnosticContext.ts';

const limit=500;
type StoredRow={ticket_number:number;attached_at:Date;context:unknown;total:number};
type ExportedRow={ticketNumber:number;attachedAt:Date;context:SupportDiagnosticContext};

/** Account-scoped export of already stored data, independent of intake flag.
 * Invalid stored data never passes through as raw JSON. No incident lookup,
 * staff data, retry keys or deletion/retention behavior. */
export async function exportSupportDiagnosticContext(db:Db,userId:string){
  if(db.driver!=='pg')return {
    rows:[] as ExportedRow[],
    coverage:{available:false,total:null,included:0,limit,truncated:false,invalidOmitted:0},
  };
  const stored=await db.query<StoredRow>(`select number as ticket_number,
      diagnostic_attached_at as attached_at, diagnostic_context as context,
      (count(*) over ())::int as total
    from support_tickets where user_id=$1 and diagnostic_context is not null
    order by diagnostic_attached_at desc,id desc limit $2`,[userId,limit]);
  const rows:ExportedRow[]=[];
  let invalidOmitted=0;
  for(const row of stored){
    try{
      if(!row.context||typeof row.context!=='object'||Array.isArray(row.context)||
        !(row.attached_at instanceof Date)||!Number.isFinite(row.attached_at.getTime()))
        throw new Error('invalid_stored_context');
      const {provenance,...fields}=row.context as Record<string,unknown>;
      if(provenance!=='user_reported'||Object.hasOwn(fields,'consent'))throw new Error('invalid_stored_context');
      const context=parseSupportDiagnosticContext({...fields,consent:true});
      if(!context)throw new Error('invalid_stored_context');
      rows.push({ticketNumber:row.ticket_number,attachedAt:row.attached_at,context});
    }catch{invalidOmitted++;}
  }
  const total=stored[0]?.total??0;
  return {rows,coverage:{available:true,total,included:rows.length,limit,
    truncated:total>stored.length,invalidOmitted}};
}
