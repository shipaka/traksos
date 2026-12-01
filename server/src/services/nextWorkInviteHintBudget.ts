import {createHash} from 'node:crypto';
import type {Db} from '../db/index.ts';

export interface InviteHintBudgetPolicy {
  enabled:boolean;
  globalPerMinute:number;
  actorPerMinute:number;
  sessionPerMinute:number;
}
type Scope={performerId:string;sessionHash:string};
type Kind='global'|'actor'|'session';
type Counter={kind:Kind;subject:string;minute:string|number;used:number};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
function integer(x:unknown):number{
  if(typeof x!=='number'&&(typeof x!=='string'||!/^\d{1,15}$/.test(x)))return NaN;
  const n=Number(x);return Number.isSafeInteger(n)&&n>=0?n:NaN;
}
const cap=(x:number)=>Number.isSafeInteger(x)&&x>0&&x<=100000;
export const INVITE_HINT_BUDGET_LOCK='traksos:next-work-invite-hint:budget:v1';

/** Candidate shared admission. All instances MUST use this same lock and table.
 * Deliberately denies on contention instead of blocking the connection pool.
 * No external side effects inside Db.tx (which may retry a deadlock).
 */
export class NextWorkInviteHintBudget {
  constructor(private readonly db:Db,private readonly policy:InviteHintBudgetPolicy){}
  async reserve(scope:Scope):Promise<boolean>{
    const p={...this.policy};
    if(p.enabled!==true||this.db.driver!=='pg'||!cap(p.globalPerMinute)||
      !cap(p.actorPerMinute)||!cap(p.sessionPerMinute)||
      p.sessionPerMinute>p.actorPerMinute||p.actorPerMinute>p.globalPerMinute||
      !uuid(scope.performerId)||typeof scope.sessionHash!=='string'||
      !/^[0-9a-f]{64}$/.test(scope.sessionHash))return false;
    const {performerId,sessionHash}=scope;
    // Do not persist the actual sessions.token_hash, even in this short-lived store.
    const sessionKey=createHash('sha256').update('next-work-invite-hint:v1:').update(performerId)
      .update(':').update(sessionHash).digest('hex');
    const keys:{kind:Kind;subject:string;limit:number}[]=[
      {kind:'global',subject:'*',limit:p.globalPerMinute},
      {kind:'actor',subject:performerId,limit:p.actorPerMinute},
      {kind:'session',subject:sessionKey,limit:p.sessionPerMinute}
    ];
    try{
      return await this.db.tx(async q=>{
        const lock=await q.one<{ok:boolean}>('select pg_try_advisory_xact_lock(hashtext($1)) as ok',[INVITE_HINT_BUDGET_LOCK]);
        if(lock?.ok!==true)return false;
        const auth=await q.one<{minute:string|number}>(`
          select floor(extract(epoch from clock_timestamp())/60)::bigint as minute
          from sessions s join users u on u.id=s.user_id
          where s.token_hash=$1 and s.user_id=$2 and s.expires_at>clock_timestamp()
            and u.status='active' and 'master'=any(u.roles) and u.admin_preview_until is null`,
          [sessionHash,performerId]);
        const minute=integer(auth?.minute);
        if(!Number.isFinite(minute))return false;
        const rows=await q.query<Counter>(`
          select kind,subject,minute,used from next_work_invite_hint_budget
          where (kind='global' and subject='*') or (kind='actor' and subject=$1)
             or (kind='session' and subject=$2)`,[performerId,sessionKey]);
        const counts=new Map<Kind,number>();
        for(const row of rows){
          const key=keys.find(k=>k.kind===row.kind&&k.subject===row.subject);
          const storedMinute=integer(row.minute),used=integer(row.used);
          if(!key||counts.has(key.kind)||!Number.isFinite(storedMinute)||
            storedMinute>minute||!Number.isFinite(used)||used<1||used>100000)return false;
          counts.set(key.kind,storedMinute===minute?used:0);
        }
        // The global row is a persistent clock fence. Never delete it during cleanup.
        if(keys.some(k=>(counts.get(k.kind)??0)>=k.limit))return false;
        // Every successful reservation increments all three counters. If any
        // statement fails the transaction rolls back; a failed commit is denial.
        for(const k of keys){
          await q.query(`
            insert into next_work_invite_hint_budget(kind,subject,minute,used)
            values($1,$2,$3,$4)
            on conflict(kind,subject) do update set minute=excluded.minute,used=excluded.used`,
            [k.kind,k.subject,minute,(counts.get(k.kind)??0)+1]);
        }
        return true;
      });
    }catch{return false;}
  }
}
