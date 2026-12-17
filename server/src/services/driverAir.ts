import { createHmac } from 'node:crypto';
import type { Db, Queryable } from '../db/index.ts';
import type { AuthUser } from '../http/router.ts';
import { bad, forbidden, notFound } from '../http/router.ts';
import { maskPhones } from '../util.ts';
import { config } from '../config.ts';
import { suggestTrakBotAirReply } from './trakbotAirPolicy.ts';

type AirRow = { id:string; author_label:string; body:string; origin:string; created_at:Date };
const isStaff = (u:AuthUser) => u.roles.includes('admin') || u.roles.includes('moderator');
const excludedFromChat = new Set(['master','tow','service','insurer','inspection_operator','admin','moderator']);
/** Only ordinary truck owners and fleet drivers can contribute to the community. */
export function canPostInDriverAir(u:Pick<AuthUser,'roles'>):boolean {
  return u.roles.some(r=>r==='client'||r==='driver') &&
    !u.roles.some(r=>excludedFromChat.has(r));
}
export function canReadDriverAir(u:Pick<AuthUser,'roles'>):boolean {
  return canPostInDriverAir(u) || u.roles.includes('admin') || u.roles.includes('moderator');
}
function allowRead(u:AuthUser) {
  if(!canReadDriverAir(u)) throw forbidden('Эфир только для водителей и владельцев автопарков');
}
function allowWrite(u:AuthUser) {
  if(!canPostInDriverAir(u)) throw forbidden('Сообщения в эфир пишут только водители и владельцы автопарков');
}
// The request's authentication snapshot may become stale while waiting for a
// transaction lock. Hold the current account row through the entire operation.
async function currentAccount(q:Queryable,id:string):Promise<AuthUser> {
  const user=await q.one<AuthUser>(`select id,phone,name,roles,status,owner_id from users
    where id=$1 and status='active' and deleted_at is null for share`,[id]);
  if(!user)throw forbidden('Доступ к эфиру отозван');
  return user;
}
function recipient(text:string):'admin'|'moderator'|null {
  // A polite insertion with punctuation can exceed the old 15-character
  // window. Recognize this explicit request without publishing its details.
  // Keep the existing conservative matches for backwards compatibility.
  const explicit=/(?:^|[^\p{L}\p{N}_])(?:позови(?:те)?|вызови(?:те)?)\s*[,—–-]?\s*пожалуйста\s*[,—–-]?\s+(админ(?:истратор)?а?|модератора?)(?![\p{L}\p{N}_])/iu.exec(text);
  if(explicit)return /^админ/i.test(explicit[1])?'admin':'moderator';
  if(/@(?:admin|админ(?:истратор)?)(?![a-zа-я])|позов.{0,15}админ|вызови.{0,15}админ/i.test(text)) return 'admin';
  if(/@(?:moderator|модератор)(?![a-zа-я])|позов.{0,15}модератор|вызови.{0,15}модератор/i.test(text)) return 'moderator';
  return null;
}
function filterMessage(raw:string):string {
  const text=raw.trim().replace(/\s+/g,' ');
  if(!text || text.length>400) throw bad('air_length','Сообщение должно содержать от 1 до 400 символов');
  if(/https?:\/\/|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(text))
    throw bad('air_links','Ссылки и адреса почты в общем эфире запрещены');
  // Community-only room: block obvious sales pitches, not ordinary questions
  // about repairs, prices, routes or parts. Real abuse can still be moderated.
  if(/(?:^|\s)(?:продам|продаю|прода[её]м|купите|покупайте|заказывайте|рекламирую|промокод|подписывайтесь|ищем клиентов)(?:\s|[!.,:;]|$)|(?:^|\s)(?:предлага(?:ю|ем)|оказыва(?:ю|ем))\s+услуги|(?:^|\s)(?:скидк[аиу]|акци[яию])\s+(?:на|для|по)\s|(?:^|\s)пишите\s+(?:в\s+личку|в\s+лс)|(?:^|\s)заходите\s+в\s+(?:наш|мо[йю]|магазин|сервис)/i.test(text))
    throw bad('air_ads','В эфире запрещена реклама и продажа услуг. Это чат водителей и владельцев автопарков.');
  return maskPhones(text).text.replace(/\b[A-HJ-NPR-Z0-9]{17}\b/gi,'[VIN скрыт]');
}
function label(user:AuthUser):string {
  const code=createHmac('sha256',config.secret).update(user.id).digest('hex').slice(0,5).toUpperCase();
  return (user.roles.includes('driver') ? 'Водитель ' : 'Владелец ') + code;
}
function expose(rows:AirRow[]) {
  return rows.map(x=>({id:x.id,author:x.author_label,body:x.body,isBot:x.origin==='bot',createdAt:x.created_at}));
}

export class DriverAirService {
  constructor(private db:Db,private now:()=>Date) {}

  async list(user:AuthUser,after=0) {
    allowRead(user);
    const cursor=Number.isSafeInteger(after)&&after>0?after:0;
    return this.db.tx(async q=>{
    const actor=await currentAccount(q,user.id);
    allowRead(actor);
    const rows=cursor
      ? await q.query<AirRow>(
          'select id::text,author_label,body,origin,created_at from driver_air_messages where hidden_at is null and id>$1 order by id asc limit 100',[cursor])
      : (await q.query<AirRow>(
          'select id::text,author_label,body,origin,created_at from driver_air_messages where hidden_at is null order by id desc limit 80')).reverse();
    const state=await q.one<{bot_enabled:boolean}>('select bot_enabled from driver_air_state where id=true');
    return {messages:expose(rows),botEnabled:!!state?.bot_enabled,canModerate:isStaff(actor),
      canConfigure:actor.roles.includes('admin'),canPost:canPostInDriverAir(actor),publicForDrivers:true};
    });
  }

  async sendReceipt(user:AuthUser,requestId:string) {
    allowWrite(user);
    return this.db.tx(async q=>{
      const actor=await currentAccount(q,user.id);
      allowWrite(actor);
      const receipt=await q.one<{support_suggested:boolean}>(
        'select support_suggested from driver_air_send_receipts where sender_id=$1 and request_id=$2',[actor.id,requestId]);
      return receipt?{state:'sent' as const,supportSuggested:receipt.support_suggested}:{state:'missing' as const};
    });
  }

  post(user:AuthUser,raw:string):Promise<{message:ReturnType<typeof expose>[number];botMessage:ReturnType<typeof expose>[number]|null;supportSuggested:boolean}>;
  post(user:AuthUser,raw:string,requestId:string|undefined):Promise<{message:ReturnType<typeof expose>[number]|null;botMessage:ReturnType<typeof expose>[number]|null;supportSuggested:boolean}>;
  async post(user:AuthUser,raw:string,requestId?:string) {
    allowWrite(user);
    const text=filterMessage(raw);
    const call=recipient(text);
    const digest=requestId?createHmac('sha256',config.secret).update('driver-air-receipt:').update(text).digest('hex'):null;
    const now=this.now();
    return this.db.tx(async q=>{
      const actor=await currentAccount(q,user.id);
      allowWrite(actor);
      // Shared row lock makes bot caps atomic across server instances.
      const state=await q.one<{bot_enabled:boolean;bot_last_at:Date|null;bot_day:string|null;bot_today:number}>(
        "select bot_enabled,bot_last_at,to_char(bot_day,'YYYY-MM-DD') as bot_day,bot_today from driver_air_state where id=true for update");
      if(!state) throw notFound('Эфир не настроен');
      // Serialize against the same transaction lock used by existing sends.
      // An exact replay is a receipt, not another message or bot action.
      if(requestId){
        const prior=await q.one<{body_digest:string;support_suggested:boolean}>(
          'select body_digest,support_suggested from driver_air_send_receipts where sender_id=$1 and request_id=$2',[actor.id,requestId]);
        if(prior){
          if(prior.body_digest!==digest)throw bad('air_request_changed','Попытка относится к другому сообщению.');
          return {message:null,botMessage:null,supportSuggested:prior.support_suggested};
        }
      }
      const rate=await q.one<{minute:number;day:number}>(
        "select count(*) filter(where created_at>$2::timestamptz-interval '1 minute')::int as minute, "+
        "count(*) filter(where created_at>$2::timestamptz-interval '1 day')::int as day "+
        "from driver_air_messages where user_id=$1 and origin='human'",[user.id,now]);
      if((rate?.minute??0)>=6||(rate?.day??0)>=80)
        throw bad('air_rate','Слишком много сообщений. Можно написать чуть позже.');
      // A lost mobile connection may cause a repeated tap; don't publish the
      // same text again, and don't let a new account flood identical adverts.
      const duplicate=await q.one(
        "select 1 from driver_air_messages where user_id=$1 and origin='human' "+
        "and body=$2 and created_at>$3::timestamptz-interval '10 minutes' "+
        "and hidden_at is null limit 1",
        [user.id,call ? 'Хочу обратиться к '+(call==='admin'?'администратору':'модератору')+' через личную поддержку.' : text,now]);
      if(duplicate) throw bad('air_duplicate','Ты уже отправлял такое сообщение недавно.');
      const body=call
        ? 'Хочу обратиться к '+(call==='admin'?'администратору':'модератору')+' через личную поддержку.'
        : text;
      const human=await q.one<AirRow>(
        "insert into driver_air_messages(user_id,author_label,body,origin,created_at) "+
        "values($1,$2,$3,'human',$4) returning id::text,author_label,body,origin,created_at",
        [actor.id,label(actor),body,now]);
      if(!human) throw bad('air_write');
      let bot:AirRow|null=null;
      if(call) {
        const note='Уточню: это проблема с заявкой, поведением участника или работой площадки? '+
          'Номер заявки, документы и контакты не публикуй здесь. '+
          'Перейди в «Личное обращение» и опиши детали — их увидят сотрудники. '+
          'Если нужен именно '+(call==='admin'?'администратор':'модератор')+', укажи это в обращении.';
        bot=await q.one<AirRow>(
          "insert into driver_air_messages(user_id,author_label,body,origin,created_at) "+
          "values(null,'TrakBot · бот',$1,'bot',$2) returning id::text,author_label,body,origin,created_at",
          [note,now]);
        // Required safe clarification does not use entertainment quotas.
      } else if(state.bot_enabled) {
        const recent=await q.query<{sender_id:string;body:string;created_at:Date}>(
          "select user_id::text as sender_id,body,created_at from driver_air_messages "+
          "where origin='human' and hidden_at is null and created_at>=$1::timestamptz-interval '1 hour' "+
          "order by id desc limit 80",[now]);
        const day=now.toISOString().slice(0,10);
        const count=state.bot_day===day?state.bot_today:0;
        const suggestion=suggestTrakBotAirReply({
          adminEnabled:true,channelKind:'public-air',nowMs:now.getTime(),
          botMessagesToday:count,lastBotAtMs:state.bot_last_at?.getTime()??null,
          recentHumans:recent.reverse().filter(x=>x.sender_id).map(x=>({
            senderId:x.sender_id,body:x.body,timestampMs:new Date(x.created_at).getTime(),
          })),
        });
        if(suggestion) {
          bot=await q.one<AirRow>(
            "insert into driver_air_messages(user_id,author_label,body,origin,created_at) "+
            "values(null,$1,$2,'bot',$3) returning id::text,author_label,body,origin,created_at",
            [suggestion.displayName,suggestion.body,now]);
          await q.query('update driver_air_state set bot_last_at=$1,bot_day=$2::date,bot_today=$3,updated_at=$1 where id=true',
            [now,day,count+1]);
        }
      }
      if(requestId)await q.query(
        'insert into driver_air_send_receipts(sender_id,request_id,body_digest,support_suggested,created_at) values ($1,$2,$3,$4,$5)',
        [actor.id,requestId,digest,!!call,now]);
      return {message:expose([human])[0],botMessage:bot?expose([bot])[0]:null,supportSuggested:!!call};
    });
  }

  async setBot(user:AuthUser,enabled:boolean) {
    if(!user.roles.includes('admin'))throw forbidden('Настройки эфира доступны администратору');
    // Repeated admin taps must not produce contradictory settings history.
    // Keep the switch and its audit record in the same transaction.
    const state=await this.db.tx(async q=>{
      const actor=await currentAccount(q,user.id);
      if(!actor.roles.includes('admin'))throw forbidden('Настройки эфира доступны администратору');
      const row=await q.one<{bot_enabled:boolean}>(`update driver_air_state
        set bot_enabled=$1,updated_at=$2
        where id=true and bot_enabled is distinct from $1
        returning bot_enabled`,[enabled,this.now()]);
      if(!row){
        const current=await q.one<{bot_enabled:boolean}>(
          'select bot_enabled from driver_air_state where id=true for update');
        if(!current)throw notFound('Эфир не настроен');
        return current.bot_enabled;
      }
      await q.query('insert into audit_log(actor_id,action,target,data) values ($1,$2,$3,$4)',
        [user.id,'air.bot_settings','driver-air',{enabled}]);
      return row.bot_enabled;
    });
    return {botEnabled:state};
  }

  async hide(user:AuthUser,id:string) {
    if(!isStaff(user))throw forbidden('Доступ только сотрудникам');
    if(!/^[1-9]\d{0,17}$/.test(id))throw bad('invalid_air_message');
    await this.db.tx(async q=>{
      const actor=await currentAccount(q,user.id);
      if(!isStaff(actor))throw forbidden('Доступ только сотрудникам');
      const row=await q.one<{id:string}>(
        `update driver_air_messages set hidden_at=$2,hidden_by=$3
          where id=$1::bigint and hidden_at is null returning id::text as id`,
        [id,this.now(),user.id]);
      if(!row)throw notFound('Сообщение не найдено');
      await q.query('insert into audit_log(actor_id,action,target,data) values ($1,$2,$3,$4)',
        [user.id,'air.message_hidden',id,{moderatorId:user.id}]);
    });
    return {hidden:true};
  }

}
