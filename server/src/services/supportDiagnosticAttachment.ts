import {isDeepStrictEqual} from 'node:util';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,type AuthUser} from '../http/router.ts';
import {parseSupportDiagnosticContext,type SupportDiagnosticContext} from '../domain/supportDiagnosticContext.ts';

type Ticket={user_id:string;status:string;diagnostic_context:unknown;diagnostic_attached_at:Date|null};
type LiveActor={roles:string[]};

async function liveActor(q:Queryable,actor:AuthUser){
  if(actor.status!=='active')throw forbidden();
  const row=await q.one<LiveActor>(`select roles from users where id=$1 and status='active'
    and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share`,[actor.id]);
  if(!row)throw forbidden();
  return row;
}
function validateStored(value:unknown):SupportDiagnosticContext|null{
  if(value===null)return null;
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('invalid_stored_support_context');
  const {provenance,...fields}=value as Record<string,unknown>;
  if(provenance!=='user_reported'||Object.hasOwn(fields,'consent'))throw new Error('invalid_stored_support_context');
  return parseSupportDiagnosticContext({...fields,consent:true});
}

/** Internal PG service. Existing ticket identity is authoritative; never create
 * a second ticket or look up arbitrary diagnostic events by correlation ID.
 * Runtime routing and retention must be explicitly decided before activation. */
export class SupportDiagnosticAttachment{
  constructor(private readonly db:Db){}
  async attach(actor:AuthUser,ticketId:string,input:unknown){
    if(this.db.driver!=='pg')throw forbidden();
    let context:SupportDiagnosticContext|null;
    try{context=parseSupportDiagnosticContext(input);}
    catch{throw bad('invalid_support_diagnostic_context');}
    return this.db.tx(async q=>{
      const ticket=await q.one<Ticket>(`select user_id,status,diagnostic_context,diagnostic_attached_at
        from support_tickets where id=$1 for update`,[ticketId]);
      if(!ticket||ticket.user_id!==actor.id)throw notFound();
      await liveActor(q,actor);
      if(context===null)return {attached:false,replayed:false};
      const existing=validateStored(ticket.diagnostic_context);
      if(existing){
        if(!isDeepStrictEqual(existing,context))throw conflict('support_diagnostic_already_attached');
        return {attached:true,replayed:true};
      }
      if(ticket.status!=='open')throw conflict('closed');
      await q.query(`update support_tickets set diagnostic_context=$2::jsonb,
        diagnostic_attached_at=now() where id=$1`,[ticketId,JSON.stringify(context)]);
      return {attached:true,replayed:false};
    });
  }
  async read(actor:AuthUser,ticketId:string){
    if(this.db.driver!=='pg')throw forbidden();
    return this.db.tx(async q=>{
      const ticket=await q.one<Ticket>(`select user_id,status,diagnostic_context,diagnostic_attached_at
        from support_tickets where id=$1 for share`,[ticketId]);
      if(!ticket)throw notFound();
      const live=await liveActor(q,actor);
      if(ticket.user_id!==actor.id&&!(actor.roles.includes('admin')&&live.roles.includes('admin')))throw notFound();
      const context=validateStored(ticket.diagnostic_context);
      return {context,attachedAt:ticket.diagnostic_attached_at};
    });
  }
}
