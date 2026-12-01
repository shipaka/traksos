import {createHash,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {z} from 'zod';
import {config} from '../config.ts';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,HttpError,type AuthUser} from '../http/router.ts';
import {odometerKm,projectOdometerWindow,type OdometerPoint,type OdometerWindow} from '../domain/fleetOdometerWindow.ts';

const uuid=z.string().uuid().refine(v=>v===v.toLowerCase());
const instant=z.string().refine(v=>Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString()===v);
const value=z.number().int().min(0).max(100000000);
const unit=z.enum(['km','mi']);
const note=z.string().trim().min(1).max(500);
const submission=z.object({vehicleId:uuid,requestKey:uuid,observedAt:instant,value,unit,
  photo:z.string().min(1000).max(1900100)}).strict();
const decision=z.discriminatedUnion('action',[
  z.object({vehicleId:uuid,evidenceId:uuid,action:z.literal('reject'),note}).strict(),
  z.object({vehicleId:uuid,evidenceId:uuid,action:z.literal('confirm'),value,unit,
    continuity:z.enum(['baseline','continuous','reset']),note}).strict(),
]);
const target=z.object({vehicleId:uuid,evidenceId:uuid}).strict();
const listSchema=z.object({vehicleId:uuid,limit:z.number().int().min(1).max(100).default(50)}).strict();
const key=()=>createHash('sha256').update('traksos-fleet-odometer-v1:'+config.secret).digest();
const hex=(b:Buffer)=>'\\x'+b.toString('hex');
function bytes(v:unknown){
  if(Buffer.isBuffer(v))return v;
  if(typeof v==='string'&&v.startsWith('\\x'))return Buffer.from(v.slice(2),'hex');
  throw Error('invalid_odometer_ciphertext');
}
function sniff(mime:string,b:Buffer){
  if(mime==='image/jpeg')return b[0]===255&&b[1]===216&&b[2]===255;
  if(mime==='image/png')return b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));
  return mime==='image/webp'&&b.length>=12&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP';
}
function parsePhoto(data:string){
  const m=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
  if(!m)throw bad('bad_image','Нужна фотография панели приборов');
  const b=Buffer.from(m[2],'base64');
  if(b.length<1000||b.length>1400000||b.toString('base64')!==m[2]||!sniff(m[1],b))
    throw bad('bad_image','Некорректная фотография');
  return {mime:m[1],b,sha:createHash('sha256').update(b).digest('hex')};
}
type Account={id:string;roles:string[];status:string;owner_id:string|null;
  deleted_at:Date|null;delete_requested_at:Date|null;admin_preview_until:Date|null};
type Vehicle={id:string;owner_id:string;driver_id:string|null;scope_since:string;driver_since:string|null};
const active=(a:Account|undefined)=>!!a&&a.status==='active'&&!a.deleted_at&&!a.delete_requested_at&&!a.admin_preview_until;
const isOwner=(a:Account|undefined)=>active(a)&&a!.owner_id===null&&a!.roles.includes('client')&&!a!.roles.includes('driver');
const iso=(v:Date|string)=>new Date(v).toISOString();
type ReviewRow={id:string;status:string;observed_at:Date|string;input_value:number;input_unit:string;
  confirmed_km:number|null;continuity:string|null;review_note:string|null;reviewed_at:Date|string|null;
  segment_id:string|null;previous_id:string|null};
// Production composition must provide a bounded full decoder/validator (not
// merely MIME magic bytes). It must reject malformed or oversized dimensions.
export type OdometerPhotoValidator=(mime:string,body:Buffer)=>Promise<void>;
export class FleetOdometerEvidence {
  constructor(private readonly db:Db,private readonly validatePhoto:OdometerPhotoValidator){}
  async capability(actor:AuthUser,vehicleId:string){
    if(!uuid.safeParse(vehicleId).success)return {submit:false,review:false};
    try{return await this.db.tx(async q=>{
      const {owner}=await this.scope(q,actor,vehicleId,false);
      return {submit:true,review:owner};
    });}catch(e){if(e instanceof HttpError&&(e.status===403||e.status===404))return {submit:false,review:false};throw e;}
  }
  private async scope(q:Queryable,actor:AuthUser,vehicleId:string,ownerOnly:boolean){
    if(this.db.driver!=='pg'||actor.status!=='active'||!uuid.safeParse(actor.id).success)throw forbidden();
    // Vehicle-first matches legacy assignment and organization scope locking.
    const v=await q.one<Vehicle>(`select id,owner_id,driver_id,
      fleet_odometer_scope_since::text as scope_since,driver_since::text as driver_since
      from vehicles where id=$1 for update`,[vehicleId]);
    if(!v)throw forbidden();
    const users=await q.query<Account>(`select id,roles,status,owner_id,deleted_at,delete_requested_at,admin_preview_until
      from users where id=any($1::uuid[]) order by id for share`,[[...new Set([actor.id,v.owner_id])]]);
    const a=users.find(u=>u.id===actor.id),o=users.find(u=>u.id===v.owner_id);
    if(!isOwner(o)||!active(a))throw forbidden();
    const owner=actor.id===v.owner_id&&isOwner(a)&&actor.owner_id===null&&actor.roles.includes('client')&&!actor.roles.includes('driver');
    const driver=!ownerOnly&&actor.roles.includes('driver')&&actor.owner_id===v.owner_id&&
      a!.roles.includes('driver')&&a!.owner_id===v.owner_id&&v.driver_id===actor.id&&v.driver_since!==null;
    if(!owner&&!driver)throw forbidden();
    return {v,owner};
  }
  async submit(actor:AuthUser,input:unknown){
    const p=submission.safeParse(input);if(!p.success)throw bad('validation','Проверьте пробег, дату и фото');
    const s=p.data,photo=parsePhoto(s.photo);
    await this.validatePhoto(photo.mime,Buffer.from(photo.b));
    return this.db.tx(async q=>{
      const {v,owner}=await this.scope(q,actor,s.vehicleId,false);
      // Compare in PostgreSQL at full timestamp precision, not truncated JS dates.
      const eligible=await q.one<{ok:boolean}>(`select ($1::timestamptz>=fleet_odometer_scope_since
        and $1::timestamptz<=clock_timestamp()
        and ($3::boolean or (driver_since is not null and $1::timestamptz>=driver_since))) as ok
        from vehicles where id=$2`,[s.observedAt,v.id,owner]);
      if(eligible?.ok!==true)throw conflict('odometer_observation_scope','Дата не относится к текущему периоду доступа');
      const prior=await q.one<{id:string;observed_at:Date|string;input_value:number;input_unit:string;sha256:string;invalidated_at:Date|null}>(`select id,observed_at,input_value,input_unit,sha256,invalidated_at
        from fleet_odometer_evidence where vehicle_id=$1 and owner_id=$2 and submitted_by=$3 and request_key=$4`,[v.id,v.owner_id,actor.id,s.requestKey]);
      if(prior){
        if(prior.invalidated_at)throw conflict('odometer_request_reused');
        if(iso(prior.observed_at)!==s.observedAt||prior.input_value!==s.value||prior.input_unit!==s.unit||prior.sha256!==photo.sha)
          throw conflict('odometer_request_reused');
        return {id:prior.id,replayed:true};
      }
      if(await q.one('select id from fleet_odometer_evidence where vehicle_id=$1 and owner_id=$2 and sha256=$3',[v.id,v.owner_id,photo.sha]))
        throw conflict('odometer_photo_reused','Эта фотография уже зарегистрирована');
      const count=await q.one<{n:number}>(`select count(*)::int as n from fleet_odometer_evidence
        where vehicle_id=$1 and owner_id=$2 and invalidated_at is null and status='pending'`,[v.id,v.owner_id]);
      if((count?.n??0)>=20)throw conflict('odometer_review_queue_full');
      const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);
      const encrypted=Buffer.concat([cipher.update(photo.b),cipher.final()]);
      const row=await q.one<{id:string}>(`insert into fleet_odometer_evidence
        (vehicle_id,owner_id,submitted_by,scope_since,request_key,observed_at,input_unit,input_value,mime,size_bytes,sha256,iv,tag,ciphertext)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id`,
        [v.id,v.owner_id,actor.id,v.scope_since,s.requestKey,s.observedAt,s.unit,s.value,photo.mime,photo.b.length,photo.sha,hex(iv),hex(cipher.getAuthTag()),hex(encrypted)]);
      if(!row)throw Error('odometer_insert_failed');
      return {id:row.id,replayed:false};
    });
  }
  async review(actor:AuthUser,input:unknown){
    const p=decision.safeParse(input);if(!p.success)throw bad('validation','Проверьте решение по пробегу');
    const s=p.data;
    return this.db.tx(async q=>{
      const {v}=await this.scope(q,actor,s.vehicleId,true);
      const row=await q.one<ReviewRow>(`select id,status,observed_at,input_value,input_unit,confirmed_km,continuity,review_note,reviewed_at,segment_id,previous_id
        from fleet_odometer_evidence where id=$1 and vehicle_id=$2 and owner_id=$3 and invalidated_at is null for update`,[s.evidenceId,v.id,v.owner_id]);
      if(!row)throw notFound();
      const km=s.action==='confirm'?odometerKm(s.value,s.unit):null;
      if(row.status!=='pending'){
        const same=s.action==='reject'?row.status==='rejected'&&row.review_note===s.note:
          row.status==='confirmed'&&row.confirmed_km===km&&row.continuity===s.continuity&&row.review_note===s.note;
        if(!same)throw conflict('odometer_already_reviewed');
        return {id:row.id,status:row.status,replayed:true};
      }
      if(s.action==='reject'){
        await q.query(`update fleet_odometer_evidence set status='rejected',reviewed_by=$2,
          reviewed_at=clock_timestamp(),review_note=$3 where id=$1`,[row.id,actor.id,s.note]);
        return {id:row.id,status:'rejected',replayed:false};
      }
      const prev=await q.one<ReviewRow>(`select id,observed_at,confirmed_km,segment_id from fleet_odometer_evidence
        where vehicle_id=$1 and owner_id=$2 and invalidated_at is null and status='confirmed'
        order by observed_at desc,id desc limit 1`,[v.id,v.owner_id]);
      if((!prev&&s.continuity!=='baseline')||(prev&&s.continuity==='baseline'))
        throw conflict('odometer_continuity_required');
      if(prev&&(iso(prev.observed_at)>=iso(row.observed_at)||
        (s.continuity==='continuous'&&(km!<prev.confirmed_km!||!prev.segment_id))))
        throw conflict('odometer_anomaly','Нужна проверка времени, показаний или замены одометра');
      const segment=s.continuity==='continuous'?prev!.segment_id:row.id;
      await q.query(`update fleet_odometer_evidence set status='confirmed',reviewed_by=$2,reviewed_at=clock_timestamp(),
        review_note=$3,confirmed_km=$4,continuity=$5,previous_id=$6,segment_id=$7 where id=$1`,
        [row.id,actor.id,s.note,km,s.continuity,prev?.id??null,segment]);
      return {id:row.id,status:'confirmed',replayed:false};
    });
  }
  async list(actor:AuthUser,input:unknown){
    const p=listSchema.safeParse(input);if(!p.success)throw bad('validation');
    return this.db.tx(async q=>{
      const {v}=await this.scope(q,actor,p.data.vehicleId,true);
      return q.query(`select id,observed_at,submitted_at,input_value,input_unit,status,confirmed_km,continuity,reviewed_at,review_note
        from fleet_odometer_evidence where vehicle_id=$1 and owner_id=$2 and invalidated_at is null
        order by (status='pending') desc,observed_at desc,id limit $3`,[v.id,v.owner_id,p.data.limit]);
    });
  }
  async photo(actor:AuthUser,input:unknown){
    const p=target.safeParse(input);if(!p.success)throw bad('validation');
    return this.db.tx(async q=>{
      const {v}=await this.scope(q,actor,p.data.vehicleId,true);
      const row=await q.one<{mime:string;iv:unknown;tag:unknown;ciphertext:unknown;sha256:string}>(`select mime,iv,tag,ciphertext,sha256
        from fleet_odometer_evidence where id=$1 and vehicle_id=$2 and owner_id=$3 and invalidated_at is null`,
        [p.data.evidenceId,v.id,v.owner_id]);
      if(!row)throw notFound();
      const decipher=createDecipheriv('aes-256-gcm',key(),bytes(row.iv));decipher.setAuthTag(bytes(row.tag));
      const body=Buffer.concat([decipher.update(bytes(row.ciphertext)),decipher.final()]);
      if(!sniff(row.mime,body)||createHash('sha256').update(body).digest('hex')!==row.sha256)
        throw Error('odometer_photo_integrity');
      return {mime:row.mime,body};
    });
  }
}

// Read only from an already authorized host report snapshot. A technical
// scope lower bound is not a legal ownership grant. No inference of expenses.
export async function readFleetOdometerWindow(q:Queryable,payerId:string,vehicleId:string,w:OdometerWindow){
  if(!uuid.safeParse(payerId).success||!uuid.safeParse(vehicleId).success||
    !instant.safeParse(w.from).success||!instant.safeParse(w.to).success||!instant.safeParse(w.asOf).success||
    w.from>=w.to||w.to>w.asOf)throw Error('invalid_odometer_window');
  const scope=await q.one<{ok:boolean}>(`select (fleet_odometer_scope_since<=$3::timestamptz) as ok
    from vehicles where id=$1 and owner_id=$2`,[vehicleId,payerId,w.from]);
  if(scope?.ok!==true)return {coverage:'unavailable' as const,start:null,end:null};
  // Review after asOf is represented as pending; never expose future decisions.
  const rows=await q.query<{id:string;observed_at:Date|string;status:OdometerPoint['status'];
    reviewed_at:Date|string|null;confirmed_km:number|null;continuity:OdometerPoint['continuity'];
    previous_id:string|null;segment_id:string|null}>(`select id,observed_at,
      case when reviewed_at>$5::timestamptz then 'pending' else status end as status,
      case when reviewed_at<=$5::timestamptz then reviewed_at end as reviewed_at,
      case when reviewed_at<=$5::timestamptz then confirmed_km end as confirmed_km,
      case when reviewed_at<=$5::timestamptz then continuity end as continuity,
      case when reviewed_at<=$5::timestamptz then previous_id end as previous_id,
      case when reviewed_at<=$5::timestamptz then segment_id end as segment_id
      from fleet_odometer_evidence where vehicle_id=$1 and owner_id=$2 and invalidated_at is null
      and observed_at>=$3 and observed_at<=$4 and submitted_at<=$5
      order by observed_at,id limit 10001`,[vehicleId,payerId,w.from,w.to,w.asOf]);
  if(rows.length>10000)return {coverage:'partial' as const,start:null,end:null};
  return projectOdometerWindow(w,rows.map(r=>({id:r.id,observedAt:iso(r.observed_at),status:r.status,
    reviewedAt:r.reviewed_at?iso(r.reviewed_at):null,km:r.confirmed_km,continuity:r.continuity,
    previousId:r.previous_id,segmentId:r.segment_id})));
}
