import {z} from 'zod';
import type {Db, Queryable} from '../db/index.ts';
import {bad, conflict, forbidden, HttpError, notFound, parse, type Ctx, type Router} from '../http/router.ts';

// This endpoint never accepts report details, arbitrary event text, raw traffic or an owner ID.
const profile=z.string().min(3).max(160).regex(/^[\p{L}\p{N} .·,\-+_/():&–]+$/u)
  .refine(v=>v===v.trim()&&!/\d{10}|[A-HJ-NPR-Z0-9]{17}/i.test(v));
const action=z.enum(['AUTO','MANUAL','GARAGE','FAVORITE','CATALOG','TRUCK','TRAILER','MAKE','MODEL','YEAR',
  'PROFILE','BLOCK','ALTERNATIVE','CONNECT','CONFIRM','EXTRA','START','STEP','REPLY','LINK','NO_REPLY',
  'REFUSED','PARTIAL','COMPLETE','FAILED','CANCELLED','TRANSPORT','JOURNAL','RX','TX','TRUNCATED',
  'J1939','OBD','SCANIA','ACTROS','ISUZU','KNORR','WABCO','FIELD','COMMAND','BACK']);
const event=z.object({
  ms:z.number().int().min(0).max(86400000), action,
  value:z.number().int().min(0).max(65535).optional(),
  service:z.enum(['OBD03','OBD07','KWP17','KWP1A','DM1','DM2','DM12','DM42','DM45','DM48']).optional(),
  command:z.string().regex(/^[0-9A-F]{3}$/).optional(),
  route:z.string().regex(/^CAN_(6_14|3_11|11_12)_(250|500)$/).optional()
}).strict().refine(e=>(!e.service||e.command==='608')&&(!e.command||e.action==='TX')&&(!e.route||e.action==='J1939'));
export const journey=z.object({
  id:z.string().uuid(), profile, year:z.number().int().min(1900).max(2100).nullable(),
  apkVersion:z.number().int().positive().max(2147483647),
  events:z.array(event).min(1).max(512)
}).strict().refine(s=>s.events.every((e,i)=>!i||e.ms>=s.events[i-1]!.ms));
type Account=(q:Queryable,c:Ctx)=>Promise<{account_id:string,owner_id:string}>;
const root='/api/admin/mini-research/journal';
const mobile='/api/mini/subscription/journal';
const accepting=()=>process.env.MINI_JOURNAL_ENABLED==='true';

export function registerMiniJourney(r:Router,db:Db,account:Account,subscriptions:()=>boolean){
  r.get(mobile,false,(c:Ctx)=>db.tx(async q=>{
    const sub=await account(q,c);
    const paused=await q.query<{profile:string}>('select profile from mini_journal_profiles where paused order by profile');
    return {accountId:sub.account_id,enabled:accepting(),paused:paused.map(p=>p.profile)};
  }));
  r.post(mobile,false,async(c:Ctx)=>{
    if(!accepting())throw forbidden();
    if(Buffer.byteLength(c.rawBody)>65536)throw bad('journal_size');
    const data=parse(journey,c.body);
    return db.tx(async q=>{
      const sub=await account(q,c);
      const old=await q.one<{same:boolean}>('select payload=$3::jsonb as same from mini_journal_sessions where owner_id=$1 and id=$2',
        [sub.owner_id,data.id,JSON.stringify(data)]);
      if(old){
        if(!old.same)throw conflict('journal_conflict');
        return {accepted:data.id};
      }
      const quota=await q.one<{n:string}>("select count(*) as n from mini_journal_sessions where owner_id=$1 and received_at>=now()-interval '24 hours'",[sub.owner_id]);
      if(Number(quota?.n)>=500)throw new HttpError(429,'journal_quota');
      // Serialize the last policy check with admin changes, including clients with stale caches.
      await q.query('insert into mini_journal_profiles(profile) values($1) on conflict do nothing',[data.profile]);
      const row=await q.one<{paused:boolean}>('select paused from mini_journal_profiles where profile=$1 for update',[data.profile]);
      if(!row||row.paused)return {skipped:data.id};
      await q.query('insert into mini_journal_sessions(owner_id,id,profile,payload) values($1,$2,$3,$4::jsonb)',
        [sub.owner_id,data.id,data.profile,JSON.stringify(data)]);
      return {accepted:data.id};
    });
  });
  r.get(root,['admin'],async()=>({
    enabled:subscriptions()&&accepting(),
    items:await db.query(`select p.profile,p.paused,count(s.seq)::int as sessions,max(s.received_at) as latest
      from mini_journal_profiles p left join mini_journal_sessions s using(profile)
      group by p.profile,p.paused order by p.paused,p.profile`)
  }));
  r.post(root+'/policy',['admin'],async(c:Ctx)=>{
    const b=parse(z.object({profile,paused:z.boolean()}).strict(),c.body);
    const row=await db.one('update mini_journal_profiles set paused=$2,changed_at=now() where profile=$1 returning profile,paused',[b.profile,b.paused]);
    if(!row)throw notFound();
    return row;
  });
  r.get(root+'/export',['admin'],async(c:Ctx)=>{
    const number=z.string().regex(/^(0|[1-9]\d{0,17})$/);
    const after=parse(number,c.query.get('after')??'0');
    const until=c.query.has('until')?parse(number,c.query.get('until')):null;
    const selected=c.query.has('profile')?parse(profile,c.query.get('profile')):null;
    const ceiling=until??(await db.one<{last:string}>('select coalesce(max(seq),0)::text as last from mini_journal_sessions'))!.last;
    const page=await db.query<{seq:string,received_at:Date,payload:unknown}>(
      `select seq,received_at,payload from mini_journal_sessions where seq>$1::bigint and seq<=$2::bigint
       and ($3::text is null or profile=$3) order by seq limit 51`,[after,ceiling,selected]);
    return {schema:1,until:ceiling,items:page.slice(0,50),next:page.length>50?page[49]!.seq:null};
  });
}
