import {createHash} from 'node:crypto';
import type {Db} from '../db/index.ts';
import type {InviteConsentActor} from './nextWorkInviteConsent.ts';
export type ConsentBudgetLane='read'|'enable'|'withdraw';
export interface ConsentLaneCaps{globalPerMinute:number;actorPerMinute:number;sessionPerMinute:number}
export type ConsentBudgetPolicy={enabled:boolean;lanes:Record<ConsentBudgetLane,ConsentLaneCaps>};
const lanes=['read','enable','withdraw'] as const;
const cap=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=1&&n<=100000;
export function validConsentBudgetPolicy(p:ConsentBudgetPolicy):boolean{
  return p?.enabled===true&&lanes.every(k=>{
    const c=p.lanes?.[k];
    return !!c&&cap(c.globalPerMinute)&&cap(c.actorPerMinute)&&cap(c.sessionPerMinute)&&
      c.sessionPerMinute<=c.actorPerMinute&&c.actorPerMinute<=c.globalPerMinute;
  });
}
const integer=(x:unknown)=>typeof x==='number'||typeof x==='string'&&/^\d{1,15}$/.test(x)?Number(x):NaN;
const valid=(x:number)=>Number.isSafeInteger(x)&&x>=0;
type Kind='global'|'actor'|'session';
type Counter={kind:Kind;subject:string;minute:string|number;used:number};
/** Separate durable lanes and locks: read/enable traffic cannot spend withdrawal
 * capacity. Database/ingress availability remains a shared dependency. */
export class NextWorkConsentBudget{
  constructor(private readonly db:Db,private readonly policy:ConsentBudgetPolicy){}
  async reserve(a:InviteConsentActor,lane:ConsentBudgetLane):Promise<boolean>{
    if(this.db.driver!=='pg'||!lanes.includes(lane)||!validConsentBudgetPolicy(this.policy)||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(a.performerId)||
      !/^[0-9a-f]{64}$/.test(a.sessionHash))return false;
    const c={...this.policy.lanes[lane]},actor={...a};
    const session=createHash('sha256').update('next-work-consent:'+lane+':'+actor.performerId+':'+actor.sessionHash).digest('hex');
    const keys:{kind:Kind;subject:string;limit:number}[]=[
      {kind:'global',subject:'*',limit:c.globalPerMinute},
      {kind:'actor',subject:actor.performerId,limit:c.actorPerMinute},
      {kind:'session',subject:session,limit:c.sessionPerMinute}
    ];
    try{return await this.db.tx(async q=>{
      const lock=await q.one<{ok:boolean}>('select pg_try_advisory_xact_lock(hashtext($1)) as ok',['next-work-consent-budget:v1:'+lane]);
      if(lock?.ok!==true)return false;
      const auth=await q.one<{minute:string|number}>(`
        select floor(extract(epoch from clock_timestamp())/60)::bigint as minute
        from sessions s join users u on u.id=s.user_id
        where s.token_hash=$1 and s.user_id=$2 and s.expires_at>clock_timestamp()
          and u.status='active' and 'master'=any(u.roles) and u.admin_preview_until is null`,
        [actor.sessionHash,actor.performerId]);
      const minute=integer(auth?.minute);if(!valid(minute))return false;
      const rows=await q.query<Counter>(`
        select kind,subject,minute,used from next_work_consent_budget where lane=$1
        and ((kind='global' and subject='*') or (kind='actor' and subject=$2)
          or (kind='session' and subject=$3))`,[lane,actor.performerId,session]);
      const counts=new Map<Kind,number>();
      for(const row of rows){
        const k=keys.find(k=>k.kind===row.kind&&k.subject===row.subject),m=integer(row.minute),n=integer(row.used);
        if(!k||counts.has(k.kind)||!valid(m)||m>minute||!cap(n))return false;
        counts.set(k.kind,m===minute?n:0);
      }
      if(keys.some(k=>(counts.get(k.kind)??0)>=k.limit))return false;
      for(const k of keys)await q.query(`
        insert into next_work_consent_budget(lane,kind,subject,minute,used)
        values($1,$2,$3,$4,$5)
        on conflict(lane,kind,subject) do update set minute=excluded.minute,used=excluded.used`,
        [lane,k.kind,k.subject,minute,(counts.get(k.kind)??0)+1]);
      return true;
    });}catch{return false;}
  }
}
