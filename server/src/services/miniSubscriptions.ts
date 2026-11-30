import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { z } from 'zod';
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, notFound, parse, HttpError, type Router, type Ctx, type AuthedCtx } from '../http/router.ts';
import { config } from '../config.ts';

const digest=(token:string)=>createHash('sha256').update(token).digest('hex');
const enabled=()=>!config.sandboxInstance&&process.env.MINI_SUBSCRIPTIONS_ENABLED==='true';
const requireEnabled=()=>{if(!enabled())throw forbidden('Mini subscriptions disabled');};
const label=z.string().max(120).refine(v=>!/[\u0000-\u001f\u007f]/.test(v));
export const privateReport=z.object({
  id:z.string().uuid(),accountId:z.string().uuid(),
  observedAt:z.number().int().min(0).max(4102444800000),
  vehicle:z.enum(['TRUCK','TRAILER']),maker:label,model:label,blockLabel:label,part:label,
  route:z.enum(['TRUCK_PORT','TRAILER_FRONT','TRAILER_SIDE','TRAILER_DIRECT','TRUCK_UNKNOWN','TRAILER_UNKNOWN']),
  format:z.enum(['J1939_DM1','J1939_DM2','J1939_CAPTURE','CAN_ENVELOPE_J1939','CAN_ENVELOPE_UDS','CAN_WINDOW_J1939','CAN_WINDOW_UDS','J1939_INVENTORY','J1587','UDS','UDS_ISOTP','UDS_IDENTITY','KWP','KWP_TRACE','UNKNOWN']),
  origin:z.enum(['UNKNOWN','TRAKSOS','AUTOCOM']),
  outcome:z.enum(['DECODED','PARTIAL','REJECTED','UNRECOGNIZED']),
  kind:z.literal('OFFLINE_IMPORT'),
  details:z.array(z.string().max(8192)).max(2048),
  apkVersion:z.number().int().min(1).max(2147483647),
  location:z.object({lat:z.number().min(-90).max(90),lon:z.number().min(-180).max(180),
    capturedAt:z.number().int().min(0).max(4102444800000),accuracyM:z.number().min(0).max(100000)}).strict().nullable()
}).strict().superRefine((v,ctx)=>{
  const allowed=v.route==='TRUCK_PORT'||(v.route==='TRAILER_FRONT'&&['UDS','UDS_IDENTITY','UNKNOWN'].includes(v.format))||
    (['TRAILER_SIDE','TRAILER_DIRECT'].includes(v.route)&&['UDS','UDS_IDENTITY','KWP','KWP_TRACE','UNKNOWN'].includes(v.format))||
    (v.route.endsWith('_UNKNOWN')&&v.format==='UNKNOWN');
  if(!v.route.startsWith(v.vehicle+'_')||!allowed||Buffer.byteLength(JSON.stringify(v),'utf8')>480000)
    ctx.addIssue({code:z.ZodIssueCode.custom,message:'Invalid report scope or size'});
  if(v.location&&Math.abs(v.location.capturedAt-v.observedAt)>30*60000)
    ctx.addIssue({code:z.ZodIssueCode.custom,message:'Location outside report time window'});
});
type Subscription={owner_id:string,account_id:string,expires_at:Date|string,revoked_at:Date|string|null,key_hash:string|null};
const active=(s:Subscription|null,now=Date.now())=>!!s&&!s.revoked_at&&new Date(s.expires_at).getTime()>now;
const metadata=(s:Subscription|null)=>s?{accountId:s.account_id,expiresAt:new Date(s.expires_at).getTime(),active:active(s),hasKey:!!s.key_hash}:null;
async function credential(q:Queryable,c:Ctx):Promise<Subscription>{
  const k=c.headers['x-mini-subscription-key'];
  if(typeof k!=='string'||! /^[0-9a-f]{64}$/.test(k))throw forbidden();
  // Lock the account first, consistent with the privacy erasure transaction.
  const owner=await q.one<{owner_id:string}>('select owner_id from mini_subscriptions where key_hash=$1',[digest(k)]);
  if(!owner)throw forbidden();
  const user=await q.one('select id from users where id::text=$1 and status=\'active\' and deleted_at is null for update',[owner.owner_id]);
  if(!user)throw forbidden();
  const s=await q.one<Subscription>('select * from mini_subscriptions where owner_id=$1 and key_hash=$2 for update',[owner.owner_id,digest(k)]);
  if(!s||s.revoked_at)throw forbidden();
  return s;
}
export function registerMiniSubscriptions(r:Router,db:Db){
  r.get('/api/admin/mini-subscriptions/:id',['admin'],async(c:AuthedCtx)=>metadata(await db.one<Subscription>('select * from mini_subscriptions where owner_id=$1',[c.params.id])));
  // Explicit expiry, not an additive operation: a retried grant cannot double the term.
  r.post('/api/admin/mini-subscriptions/:id',['admin'],async(c:AuthedCtx)=>{
    requireEnabled();
    const b=parse(z.object({expiresAt:z.number().int().min(0).max(4102444800000)}).strict(),c.body);
    if(b.expiresAt<=Date.now()||b.expiresAt>Date.now()+731*86400000)throw bad('mini_expiry');
    return db.tx(async(q)=>{
      const u=await q.one('select id from users where id::text=$1 and status=\'active\' and deleted_at is null for update',[c.params.id]);
      if(!u)throw notFound('Аккаунт не найден');
      const s=await q.one<Subscription>(`insert into mini_subscriptions(owner_id,account_id,expires_at) values($1,$2,$3)
        on conflict(owner_id) do update set expires_at=excluded.expires_at,revoked_at=null,updated_at=now() returning *`,
        [c.params.id,randomUUID(),new Date(b.expiresAt)]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',[c.user.id,'mini.subscription.grant',c.params.id,{expiresAt:b.expiresAt}]);
      return metadata(s);
    });
  });
  r.post('/api/admin/mini-subscriptions/:id/revoke',['admin'],async(c:AuthedCtx)=>{
    requireEnabled();
    await db.tx(async(q)=>{
      await q.query('update mini_subscriptions set revoked_at=now(),key_hash=null,updated_at=now() where owner_id=$1',[c.params.id]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',[c.user.id,'mini.subscription.revoke',c.params.id,{}]);
    });
    return {ok:true};
  });
  r.get('/api/me/mini-subscription',true,async(c:AuthedCtx)=>metadata(await db.one<Subscription>('select * from mini_subscriptions where owner_id=$1',[c.user.id])));
  r.post('/api/me/mini-subscription/key',true,async(c:AuthedCtx)=>{
    requireEnabled();
    return db.tx(async(q)=>{
      const u=await q.one('select id from users where id::text=$1 and status=\'active\' and deleted_at is null for update',[c.user.id]);
      if(!u)throw forbidden();
      const s=await q.one<Subscription>('select * from mini_subscriptions where owner_id=$1 for update',[c.user.id]);
      if(!s||!active(s))throw forbidden('Нет действующей подписки');
      const token=randomBytes(32).toString('hex');
      await q.query('update mini_subscriptions set key_hash=$2,updated_at=now() where owner_id=$1',[c.user.id,digest(token)]);
      return {token,accountId:s.account_id,expiresAt:new Date(s.expires_at).getTime()};
    });
  });
  r.get('/api/mini/subscription',false,async(c:Ctx)=>{
    requireEnabled();
    return db.tx(async(q)=>metadata(await credential(q,c)));
  });
  r.post('/api/mini/private-reports',false,async(c:Ctx)=>{
    requireEnabled();
    const report=parse(privateReport,c.body);
    if(report.observedAt>Date.now()+86400000)throw bad('mini_report_future');
    return db.tx(async(q)=>{
      const s=await credential(q,c);
      if(report.accountId!==s.account_id)throw forbidden();
      const old=await q.one<{same:boolean}>('select payload=$3::jsonb as same from mini_private_reports where owner_id=$1 and id=$2',[s.owner_id,report.id,JSON.stringify(report)]);
      if(old){if(!old.same)throw conflict('mini_report_conflict');return {accepted:report.id};}
      // Timestamp is declared by the phone, not verified evidence of a scan.
      if(report.observedAt>new Date(s.expires_at).getTime())throw forbidden('Подписка истекла на момент записи');
      const count=await q.one<{n:string}>("select count(*) as n from mini_private_reports where owner_id=$1 and received_at>=now()-interval '24 hours'",[s.owner_id]);
      if(Number(count?.n??0)>=500)throw new HttpError(429,'mini_report_quota');
      await q.query('insert into mini_private_reports(owner_id,id,observed_at,payload) values($1,$2,$3,$4::jsonb)',[s.owner_id,report.id,new Date(report.observedAt),JSON.stringify(report)]);
      return {accepted:report.id};
    });
  });
  r.get('/api/me/mini-reports',true,async(c:AuthedCtx)=>{
    const at=c.query.get('beforeAt'),id=c.query.get('beforeId');
    if((at===null)!==(id===null))throw bad('mini_cursor');
    const before=at===null?null:parse(z.string().datetime({offset:true}),at);
    const beforeId=id===null?null:parse(z.string().uuid(),id);
    const rows=await db.query<{id:string,observed_at:Date|string,received_at:Date|string,payload:unknown}>(
      `select id,observed_at,received_at,payload from mini_private_reports where owner_id=$1
        and ($2::timestamptz is null or (observed_at,id)<($2::timestamptz,$3::uuid))
        order by observed_at desc,id desc limit 21`,[c.user.id,before,beforeId]);
    const items=rows.slice(0,20),last=items.at(-1);
    return {items,next:rows.length>20&&last?{beforeAt:new Date(last.observed_at).toISOString(),beforeId:last.id}:null};
  });
  r.delete('/api/me/mini-reports/:id',true,async(c:AuthedCtx)=>{
    const id=parse(z.string().uuid(),c.params.id);
    await db.query('delete from mini_private_reports where owner_id=$1 and id=$2',[c.user.id,id]);
    return {ok:true};
  });
}
