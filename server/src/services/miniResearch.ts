import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { bad, forbidden, conflict, parse, HttpError, type Router, type Ctx } from '../http/router.ts';
import { config } from '../config.ts';
import { registerMiniReview } from './miniResearchReview.ts';

const field=z.string().max(48).regex(/^[\p{L}\p{N} .\-/+_()]*$/u);
const formats=['J1939_DM1','J1939_DM2','J1939_CAPTURE','CAN_ENVELOPE_J1939','CAN_ENVELOPE_UDS','CAN_WINDOW_J1939','CAN_WINDOW_UDS','J1939_INVENTORY','J1587','UDS','UDS_ISOTP','UDS_IDENTITY','KWP','KWP_TRACE','UNKNOWN'] as const;
export const miniEvent=z.object({
  id:z.string().uuid(), vehicle:z.enum(['TRUCK','TRAILER']),
  route:z.enum(['TRUCK_PORT','TRAILER_FRONT','TRAILER_SIDE','TRAILER_DIRECT','TRUCK_UNKNOWN','TRAILER_UNKNOWN']),
  format:z.enum(formats), origin:z.enum(['UNKNOWN','TRAKSOS','AUTOCOM']),
  reason:z.enum(['UNKNOWN_CODE','MEMORY_UNAVAILABLE','UNKNOWN_ECU','NO_DICTIONARY']),
  maker:field,part:field,hw:field,sw:field,
  tokenKind:z.enum(['NONE','DTC','KWP_SID']),token:z.string().max(48),
  occurrences:z.number().int().min(1).max(2147483647),
  apkVersion:z.number().int().min(1).max(2147483647)
}).strict().superRefine((v,ctx)=>{
  const allowed=v.route==='TRUCK_PORT'?formats:
    v.route==='TRAILER_SIDE'||v.route==='TRAILER_DIRECT'?['UDS','UDS_IDENTITY','KWP','KWP_TRACE','UNKNOWN']:
    v.route==='TRAILER_FRONT'?['UDS','UDS_IDENTITY','UNKNOWN']:['UNKNOWN'];
  if(!v.route.startsWith(v.vehicle+'_')||!allowed.includes(v.format)||
     (v.tokenKind==='NONE'&&v.token!=='')||
     (v.reason==='UNKNOWN_CODE'&&v.tokenKind==='NONE')||
     (v.tokenKind==='DTC'&&!/^[A-Z0-9][A-Z0-9 ./_-]{0,47}$/.test(v.token))||
     (v.tokenKind==='KWP_SID'&&(v.format!=='KWP_TRACE'||! /^(TX|RX|NRC ДЛЯ SID) [0-9A-F]{2}$/.test(v.token))))
    ctx.addIssue({code:z.ZodIssueCode.custom,message:'Invalid route or diagnostic token'});
});
export function miniPublishedRelease(env:NodeJS.ProcessEnv=process.env){
  const code=Number(env.MINI_RELEASE_VERSION_CODE??0),name=env.MINI_RELEASE_VERSION_NAME??'';
  if(!Number.isSafeInteger(code)||code<1||code>2147483647||! /^[A-Za-z0-9._-]{1,48}$/.test(name)||env.MINI_RELEASE_PUBLISHED!=='true')return {available:false as const};
  return {available:true as const,versionCode:code,versionName:name,packageName:'ru.traksos.minidiagnostic',url:'https://www.rustore.ru/catalog/app/ru.traksos.minidiagnostic'};
}
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
export function registerMiniResearch(r:Router,db:Db){
  registerMiniReview(r,db,v=>parse(miniEvent,v),()=>miniPublishedRelease(),()=>config.sandboxInstance);
  r.get('/api/mini/release',false,()=>config.sandboxInstance?{available:false}:miniPublishedRelease());
  r.post('/api/admin/mini-research/keys',['admin'],async()=>{
    if(config.sandboxInstance)throw forbidden('Mini research disabled in sandbox');
    const token=randomBytes(32).toString('hex'),id=randomUUID();
    await db.query('insert into mini_research_keys(id,secret_hash) values ($1,$2)',[id,hash(token)]);
    return {id,token};
  });
  r.get('/api/admin/mini-research/keys',['admin'],()=>db.query('select id,created_at,revoked_at from mini_research_keys order by created_at desc limit 200'));
  r.post('/api/admin/mini-research/keys/:id/revoke',['admin'],async(c:Ctx)=>{
    const id=parse(z.string().uuid(),c.params.id);
    await db.query('update mini_research_keys set revoked_at=now() where id=$1 and revoked_at is null',[id]);
    return {ok:true};
  });
  r.post('/api/mini/research/events',false,async(c:Ctx)=>{
    if(config.sandboxInstance||process.env.MINI_RESEARCH_ENABLED!=='true')throw forbidden('Mini research disabled');
    const token=c.headers['x-mini-research-key'];
    if(typeof token!=='string'||! /^[0-9a-f]{64}$/.test(token))throw forbidden();
    if(c.rawBody.length>4000)throw bad('mini_size');
    const event=parse(miniEvent,c.body);
    return db.tx(async(q)=>{
      // Serializes uploads per credential, checks revocation and daily quota.
      const k=await q.one<{id:string}>('select id from mini_research_keys where secret_hash=$1 and revoked_at is null for update',[hash(token)]);
      if(!k)throw forbidden();
      const old=await q.one<{same:boolean}>('select (payload=$2::jsonb) as same from mini_research_events where id=$1',[event.id,JSON.stringify(event)]);
      if(old){if(!old.same)throw conflict('mini_event_conflict');return {accepted:event.id};}
      const count=await q.one<{n:string}>("select count(*) as n from mini_research_events where key_id=$1 and received_at>=now()-interval '24 hours'",[k.id]);
      if(Number(count?.n??0)>=1000)throw new HttpError(429,'mini_quota');
      const inserted=await q.one<{id:string}>('insert into mini_research_events(id,key_id,payload) values ($1,$2,$3::jsonb) on conflict(id) do nothing returning id',[event.id,k.id,JSON.stringify(event)]);
      if(!inserted)throw conflict('mini_event_conflict');
      return {accepted:event.id};
    });
  });
  r.get('/api/admin/mini-research/export',['admin'],async(c:Ctx)=>{
    const after=c.query.get('after');
    const cursor=after?parse(z.string().uuid(),after):'00000000-0000-0000-0000-000000000000';
    const rows=await db.query<{id:string,received_at:unknown,payload:unknown}>('select id,received_at,payload from mini_research_events where id>$1 order by id limit 501',[cursor]);
    const page=rows.slice(0,500);
    return {schema:1,items:page,next:rows.length>500?page[page.length-1]!.id:null};
  });
}
