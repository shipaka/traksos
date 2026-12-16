import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,HttpError,notFound,type AuthUser} from '../http/router.ts';
import {resolveDtcDiscussion} from '../domain/techBaseDtcDiscussionScope.ts';

type Scope=Parameters<typeof resolveDtcDiscussion>[2];
type Receipt={id:string;receipt:'received'};
export const discussionReportReasons=['incorrect','unsafe','spam','private_data'] as const;
type DiscussionReportReason=(typeof discussionReportReasons)[number];
const validCommentId=(id:string)=>/^\d{1,19}$/.test(id)&&BigInt(id)<=9223372036854775807n;
const requestKey=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digits=/(?:^|[^\d])(?:\+?7|8)[\s().-]*\d{3}[\s().-]*\d{3}[\s().-]*\d{2}[\s().-]*\d{2}(?!\d)/;
const directContact=/[\w.%+-]+@[\w.-]+\.[a-z]{2,}|(?:https?:\/\/|www\.|t\.me\/|wa\.me\/)|\b[A-HJ-NPR-Z0-9]{17}\b|(?:^|[^\p{L}\p{N}])[АВЕКМНОРСТУХABEKMHOPCTYX]\s*\d{3}\s*[АВЕКМНОРСТУХABEKMHOPCTYX]{2}\s*\d{2,3}(?![\p{L}\p{N}])|(?:телефон|vin|госномер|паспорт)\s*:/iu;

export function cleanDiscussionComment(v:unknown){
  if(typeof v!=='string'||v.length>4000)throw bad('discussion_length','Нужно от 20 до 800 символов по делу');
  const body=v.normalize('NFKC').replace(/[\p{Cf}\p{Cc}]/gu,x=>/\s/u.test(x)?' ':'').replace(/\s+/g,' ').trim();
  const length=[...body].length;
  if(length<20||length>800)throw bad('discussion_length','Нужно от 20 до 800 символов по делу');
  if(directContact.test(body)||digits.test(body))
    throw bad('discussion_private_data','Уберите ссылки, рекламу и личные данные');
  return body;
}

export class DtcDiscussionService {
  constructor(private readonly db:Db){}
  private async liveRoles(q:Queryable,user:AuthUser,write=false){
    // Writers for one account serialize here. The quota counts committed
    // rows, including pending/hidden ones, and cannot be bypassed by retries.
    const current=await q.one<{roles:string[]}>(
      "select roles from users where id=$1 and status='active' and deleted_at is null "+(write?'for update':'for share'),[user.id]);
    if(!current)throw forbidden();
    return user.roles.filter(r=>current.roles.includes(r));
  }
  async approved(user:AuthUser,scope:Scope){
    return this.db.tx(async q=>{
      const roles=await this.liveRoles(q,user);
      const thread=await resolveDtcDiscussion(q,roles,scope);
      if(!thread)throw notFound('Точная привязка обсуждения не подтверждена');
      const items=await q.query<{id:string;body:string;created_at:string}>(
        "select id::text as id,body,created_at from technical_dtc_discussion_comments where thread_key=$1 and state='approved' order by id desc limit 30",[thread]);
      return {items};
    });
  }
  async submit(user:AuthUser,scope:Scope,bodyInput:unknown,requestId:string):Promise<Receipt>{
    if(typeof requestId!=='string'||!requestKey.test(requestId))throw bad('discussion_request_id','Неверный номер отправки');
    return this.db.tx(async q=>{
      const roles=await this.liveRoles(q,user,true);
      if(!roles.some(r=>r==='master'||r==='service'))throw forbidden('Комментировать могут только проверенные мастера');
      const profile=await q.one<{verification:string}>('select verification from performer_profiles where user_id=$1 for share',[user.id]);
      if(profile?.verification!=='approved')throw forbidden('Комментировать могут только проверенные мастера');
      const thread=await resolveDtcDiscussion(q,roles,scope);
      if(!thread)throw notFound('Точная привязка обсуждения не подтверждена');
      const body=cleanDiscussionComment(bodyInput);
      const hash=createHash('sha256').update(body.toLowerCase()).digest('hex');
      const receipt=(id:string):Receipt=>({id,receipt:'received'}); // Never promise publication.
      const duplicate=await q.one<{id:string;thread_key:string;body_sha:string}>(
        'select c.id::text as id,c.thread_key,c.body_sha from technical_dtc_discussion_receipts r join technical_dtc_discussion_comments c on c.id=r.comment_id and c.author_id=r.author_id where r.author_id=$1 and r.client_request_id=$2',[user.id,requestId]);
      if(duplicate){
        if(duplicate.thread_key!==thread||duplicate.body_sha!==hash)throw conflict('discussion_request_conflict','Повтор относится к другой отправке');
        return receipt(duplicate.id);
      }
      const sameText=await q.one<{id:string}>('select id::text as id from technical_dtc_discussion_comments where author_id=$1 and thread_key=$2 and body_sha=$3',[user.id,thread,hash]);
      const remember=async (id:string)=>{
        await q.query('insert into technical_dtc_discussion_receipts(author_id,client_request_id,comment_id) values($1,$2,$3::bigint)',[user.id,requestId,id]);
        return receipt(id);
      };
      if(sameText)return remember(sameText.id);
      const count=await q.one<{count:number}>("select count(*)::int as count from technical_dtc_discussion_comments where author_id=$1 and created_at>=now()-interval '1 hour'",[user.id]);
      if((count?.count??0)>=5)throw new HttpError(429,'discussion_rate_limit','Не больше пяти новых комментариев за час');
      const row=await q.one<{id:string}>('insert into technical_dtc_discussion_comments(thread_key,author_id,client_request_id,body,body_sha) values($1,$2,$3,$4,$5) returning id::text as id',[thread,user.id,requestId,body,hash]);
      if(!row)throw new Error('DTC discussion insert returned no row');
      return remember(row.id);
    });
  }
  async report(user:AuthUser,scope:Scope,id:string,reason:DiscussionReportReason){
    if(!validCommentId(id))throw notFound();
    if(!discussionReportReasons.includes(reason))throw bad('discussion_report_reason','Укажите причину жалобы');
    return this.db.tx(async q=>{
      const roles=await this.liveRoles(q,user,true);
      const thread=await resolveDtcDiscussion(q,roles,scope);
      if(!thread)throw notFound('Точная привязка обсуждения не подтверждена');
      const comment=await q.one<{id:string}>(
        "select id::text as id from technical_dtc_discussion_comments where id=$1::bigint and thread_key=$2 and state='approved' for share",[id,thread]);
      if(!comment)throw notFound('Комментарий не найден');
      const receipt={receipt:'received' as const};
      const existing=await q.one("select 1 from technical_dtc_discussion_reports where comment_id=$1::bigint and reporter_id=$2",[id,user.id]);
      if(existing)return receipt;
      const recent=await q.one<{count:number}>("select count(*)::int as count from technical_dtc_discussion_reports where reporter_id=$1 and created_at>=now()-interval '1 hour'",[user.id]);
      if((recent?.count??0)>=10)throw new HttpError(429,'discussion_report_rate_limit','Не больше десяти новых жалоб за час');
      await q.query("insert into technical_dtc_discussion_reports(comment_id,reporter_id,reason) values($1::bigint,$2,$3)",[id,user.id,reason]);
      return receipt;
    });
  }
  async moderationQueue(user:AuthUser,scope:Scope){
    return this.db.tx(async q=>{
      const roles=await this.liveRoles(q,user);
      if(!roles.some(r=>r==='admin'||r==='moderator'))throw forbidden();
      const thread=await resolveDtcDiscussion(q,roles,scope);
      if(!thread)throw notFound('Точная привязка обсуждения не подтверждена');
      const items=await q.query(
        `select c.id::text as id,c.body,c.state,c.created_at,
          (select count(*)::int from technical_dtc_discussion_reports r where r.comment_id=c.id) as report_count
          from technical_dtc_discussion_comments c where c.thread_key=$1 and c.state in ('pending','approved')
          order by case when c.state='pending' then 0 else 1 end,report_count desc,c.id desc limit 50`,[thread]);
      return {items};
    });
  }
  async review(user:AuthUser,scope:Scope,id:string,decision:'approved'|'rejected'|'hidden',note:string){
    if(!validCommentId(id))throw notFound();
    const reason=note.trim().replace(/\s+/g,' ');
    if(reason.length<10||reason.length>300)throw bad('discussion_review_note','Нужно кратко указать основание (10–300 символов)');
    return this.db.tx(async q=>{
      const roles=await this.liveRoles(q,user);
      if(!roles.some(r=>r==='admin'||r==='moderator'))throw forbidden();
      const thread=await resolveDtcDiscussion(q,roles,scope);
      if(!thread)throw notFound('Точная привязка обсуждения не подтверждена');
      const row=await q.one<{id:string;state:string}>(
        "update technical_dtc_discussion_comments set state=$3,reviewed_by=$4,reviewed_at=now(),review_reason=$5 where id=$1::bigint and thread_key=$2 and author_id<>$4 and state=$6 returning id::text as id,state",
        [id,thread,decision,user.id,reason,decision==='hidden'?'approved':'pending']);
      if(!row)throw notFound('Комментарий не найден или уже проверен');
      return row;
    });
  }
}
