import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import {maskPhones} from '../util.ts';

const keyPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const topic='Не работает приложение';
type Notice={kind:'normal';title:string;body:string;data:{ticketId:string}};
type Intake=(q:Queryable)=>Promise<string[]>;
type Delivery=(ids:string[],notice:Notice)=>Promise<unknown>;

/** Internal standalone intake only. The caller must supply the existing
 * SupportService staff routing policy using the provided transaction.
 * No separate ticket registry, order/ledger action or runtime route. */
export async function createSupportTechnicalReport(db:Db,actor:AuthUser,input:unknown,
  now:()=>Date,intake:Intake,deliver:Delivery){
  if(db.driver!=='pg'||actor.status!=='active')throw forbidden();
  if(!input||typeof input!=='object'||Array.isArray(input))throw bad('invalid_technical_report');
  const fields=input as Record<string,unknown>;
  if(Object.keys(fields).sort().join(',')!=='reportKey,text'||
    typeof fields.reportKey!=='string'||!keyPattern.test(fields.reportKey)||
    typeof fields.text!=='string'||fields.text.length>2000||fields.text.trim().length<3)
    throw bad('invalid_technical_report');
  const key=fields.reportKey,safeText=maskPhones(fields.text.trim()).text;
  const result=await db.tx(async q=>{
    await q.query('select pg_advisory_xact_lock(hashtext($1))',['support:technical:'+actor.id+':'+key]);
    const user=await q.one('select id from users where id=$1 and status=\'active\' and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share',[actor.id]);
    if(!user)throw forbidden();
    const existing=await q.one<{id:string;body:string|null}>(`select t.id,
      (select m.body from support_messages m where m.ticket_id=t.id order by m.id limit 1) as body
      from support_tickets t where t.user_id=$1 and t.technical_report_key=$2 for update`,[actor.id,key]);
    if(existing){
      if(existing.body!==safeText)throw conflict('technical_report_key_conflict');
      return {id:existing.id,replayed:true as const};
    }
    const ticket=await q.one<{id:string;number:number}>(`insert into support_tickets
      (user_id,topic,technical_report_key,sla_deadline_at)
      values ($1,$2,$3,$4) returning id,number`,[actor.id,topic,key,new Date(now().getTime()+3600000)]);
    if(!ticket)throw new Error('support_ticket_not_created');
    await q.query('insert into support_messages(ticket_id,sender_id,body) values ($1,$2,$3)',[ticket.id,actor.id,safeText]);
    const ids=[...new Set(await intake(q))];
    const notice:Notice={kind:'normal',title:'Обращение №'+ticket.number+': '+topic,
      body:'Поступило техническое обращение',data:{ticketId:ticket.id}};
    for(const id of ids)await q.query(`insert into notifications(user_id,kind,title,body,data)
      values ($1,'support',$2,$3,$4)`,[id,notice.title,notice.body,notice.data]);
    return {id:ticket.id,replayed:false as const,ids,notice};
  });
  // A lost optional push must not invalidate the committed ticket or inbox.
  if(!result.replayed){try{await deliver(result.ids,result.notice);}catch{}}
  return {id:result.id,replayed:result.replayed};
}
