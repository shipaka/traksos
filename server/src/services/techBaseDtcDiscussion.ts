import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,HttpError,notFound,type AuthUser} from '../http/router.ts';
import {resolveDtcDiscussion} from '../domain/techBaseDtcDiscussionScope.ts';

type Scope=Parameters<typeof resolveDtcDiscussion>[2];
type Receipt={id:string;receipt:'received'};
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
        'select id::text as id,thread_key,body_sha from technical_dtc_discussion_comments where author_id=$1 and client_request_id=$2',[user.id,requestId]);
      if(duplicate){
        if(duplicate.thread_key!==thread||duplicate.body_sha!==hash)throw conflict('discussion_request_conflict','Повтор относится к другой отправке');
        return receipt(duplicate.id);
      }
      const sameText=await q.one<{id:string}>('select id::text as id from technical_dtc_discussion_comments where author_id=$1 and thread_key=$2 and body_sha=$3',[user.id,thread,hash]);
      if(sameText)return receipt(sameText.id);
      const count=await q.one<{count:number}>("select count(*)::int as count from technical_dtc_discussion_comments where author_id=$1 and created_at>=now()-interval '1 hour'",[user.id]);
      if((count?.count??0)>=5)throw new HttpError(429,'discussion_rate_limit','Не больше пяти новых комментариев за час');
      const row=await q.one<{id:string}>('insert into technical_dtc_discussion_comments(thread_key,author_id,client_request_id,body,body_sha) values($1,$2,$3,$4,$5) returning id::text as id',[thread,user.id,requestId,body,hash]);
      if(!row)throw new Error('DTC discussion insert returned no row');
      return receipt(row.id);
    });
  }
}
