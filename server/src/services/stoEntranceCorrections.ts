import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';
import { centerLocationFingerprint, entranceRequestHash, isEntranceUuid, normalizeEntranceDecision,
  normalizeEntrancePoint, normalizeEntranceProposal, sameEntrancePoint, type CenterSnapshot,
  type EntranceProposal, type EntranceDecision } from '../domain/stoEntranceCorrection.ts';

import { applyDirectoryEntrance, directoryEntranceFingerprint, directoryEntranceVisible, isDirectoryEntranceId,
  lockDirectoryEntrance, type DirectoryEntranceSnapshot } from './stoDirectoryEntranceSource.ts';

type CorrectionStatus='pending'|'approved'|'rejected'|'stale';
type CorrectionRow={
  id:string;center_id:string|null;directory_id?:string|null;reporter_id:string|null;request_hash:string;base_fingerprint:string;
  base_location:{name:string;address:string;lat:number|null;lng:number|null};
  proposal:EntranceProposal;status:CorrectionStatus;decision:EntranceDecision|{decision:'stale';note:string}|null;
  reviewer_id:string|null;created_at:Date|string;decided_at:Date|string|null;
};
type LiveActor={id:string;roles:string[]};
const publicAck=(row:CorrectionRow)=>({id:row.id,centerId:row.center_id??row.directory_id,status:row.status,createdAt:row.created_at,decidedAt:row.decided_at});
const centerFields='id,owner_id,name,address,lat,lng,verification,paused';
const isVisible=(row:CenterSnapshot)=>row.verification==='approved'&&!row.paused;
async function actor(q:Queryable,user:AuthUser,staff:boolean):Promise<LiveActor>{
  const live=await q.one<LiveActor>(
    "select id,roles from users where id=$1 and status='active' and deleted_at is null and admin_preview_until is null for share",[user.id]);
  if(!live||!Array.isArray(live.roles))throw forbidden();
  const isStaff=live.roles.some(r=>r==='admin'||r==='moderator');
  if(staff?!isStaff:isStaff||!live.roles.some(r=>r==='client'||r==='driver'))throw forbidden();
  return live;
}
function validateId(value:string){if(!isEntranceUuid(value))throw bad('bad_id','Некорректный идентификатор');}
function base(c:CenterSnapshot|DirectoryEntranceSnapshot){return {name:c.name,address:c.address,lat:c.lat,lng:c.lng};}

/** Explicit candidate. No route calls this until the schema and ACL are approved. */
export class StoEntranceCorrections {
  constructor(private db:Db,private readonly enabled=false,private readonly directoryEnabled=false){}
  private guard(){if(!this.enabled)throw notFound();}
  private target(id:string):'center_id'|'directory_id' {
    if(isEntranceUuid(id))return 'center_id';
    if(this.directoryEnabled&&isDirectoryEntranceId(id))return 'directory_id';
    throw bad('bad_id','Некорректный идентификатор СТО');
  }
  private async lockTarget(q:Queryable,id:string,kind:'center_id'|'directory_id'){
    if(kind==='directory_id'){
      const c=await lockDirectoryEntrance(q,id);
      return c?{kind,site:c,visible:directoryEntranceVisible(c),fingerprint:directoryEntranceFingerprint(c),ownerId:null}:null;
    }
    const c=await q.one<CenterSnapshot>('select '+centerFields+' from service_centers where id=$1 for update',[id]);
    return c?{kind,site:c,visible:isVisible(c),fingerprint:centerLocationFingerprint(c),ownerId:c.owner_id}:null;
  }
  async staffCapability(user:AuthUser){
    if(!this.enabled)return {enabled:false as const};
    return this.db.tx(async q=>{await actor(q,user,true);return {enabled:true as const};});
  }
  async directoryCapability(user:AuthUser,id:string){
    this.guard();if(!this.directoryEnabled||!isDirectoryEntranceId(id))throw notFound();
    return this.db.tx(async q=>{
      await actor(q,user,false);
      const site=await q.one<DirectoryEntranceSnapshot>(
        'select id,name,address,lat,lng,state,revision,source_reuse_checked,location_checked from sto_directory_sites where id=$1 for share',[id]);
      if(!site||!directoryEntranceVisible(site))throw notFound();
      return {id,enabled:true as const};
    });
  }
  async submit(user:AuthUser,centerId:string,requestId:string,input:unknown){
    this.guard();const kind=this.target(centerId);validateId(requestId);
    const proposal=normalizeEntranceProposal(input);
    if(!proposal)throw bad('entrance_proposal','Укажите точку или ориентир и источник сведений');
    const hash=entranceRequestHash(centerId,proposal);
    return this.db.tx(async q=>{
      await actor(q,user,false);
      // Serialize exact idempotency key before reading existing/new proposals.
      await q.query('select pg_advisory_xact_lock(hashtext($1))',['sto_entrance:'+user.id+':'+requestId]);
      const old=await q.one<CorrectionRow>('select * from sto_entrance_corrections where reporter_id=$1 and request_id=$2',[user.id,requestId]);
      if(old){if(old.request_hash!==hash)throw conflict('entrance_request_reused','Повторный ключ относится к другому предложению');return publicAck(old);}
      const target=await this.lockTarget(q,centerId,kind);
      if(!target||!target.visible)throw notFound('СТО не найдена');
      const c=target.site;
      if(target.ownerId===user.id)throw forbidden('Свою точку изменяют через кабинет СТО');
      if(kind==='directory_id'&&proposal.point&&Math.abs(proposal.point.lat)>85)throw bad('entrance_point','Координаты вне диапазона карты');
      const pending=await q.one<{id:string}>("select id from sto_entrance_corrections where "+kind+"=$1 and reporter_id=$2 and status='pending'",[centerId,user.id]);
      if(pending)throw conflict('entrance_pending','Предыдущее предложение ещё проверяется');
      if(proposal.point&&sameEntrancePoint(proposal.point,normalizeEntrancePoint({lat:c.lat,lng:c.lng}))&&!proposal.landmark)
        throw bad('entrance_no_change','Предложенная точка совпадает с текущей');
      const row=await q.one<CorrectionRow>(
        'insert into sto_entrance_corrections('+kind+',reporter_id,request_id,request_hash,base_fingerprint,base_location,proposal)'+
        ' values($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb) returning *',
        [centerId,user.id,requestId,hash,target.fingerprint,JSON.stringify(base(c)),JSON.stringify(proposal)]);
      if(!row)throw conflict('entrance_create','Не удалось сохранить предложение');
      return publicAck(row);
    });
  }
  async mine(user:AuthUser,centerId:string){
    this.guard();const kind=this.target(centerId);
    return this.db.tx(async q=>{
      await actor(q,user,false);
      const rows=await q.query<CorrectionRow>(
        'select * from sto_entrance_corrections where reporter_id=$1 and '+kind+'=$2 order by created_at desc,id desc limit 50',
        [user.id,centerId]);
      return rows.map(publicAck);
    });
  }
  async queue(user:AuthUser,centerId:string|null,status:CorrectionStatus,after?:{createdAt:string;id:string}){
    this.guard();const kind=centerId===null?'center_id':this.target(centerId);
    if(!['pending','approved','rejected','stale'].includes(status))throw bad('entrance_status','Неизвестный статус');
    if(after&&(!isEntranceUuid(after.id)||!Number.isFinite(Date.parse(after.createdAt))))throw bad('entrance_cursor','Некорректная страница');
    return this.db.tx(async q=>{
      await actor(q,user,true);
      // PostgreSQL exact ordering cursor includes microseconds, not a JS Date round trip.
      const rows=await q.query<CorrectionRow & {cursor_at:string;center_name:string}>(
        'select p.*,p.created_at::text as cursor_at,coalesce(c.name,p.base_location->>\'name\') as center_name from sto_entrance_corrections p '+
        'left join service_centers c on c.id=p.center_id where p.status=$1 '+
        (this.directoryEnabled?'':'and p.center_id is not null ')+
        'and ($2::text is null or p.'+kind+'::text=$2) '+
        'and ($3::timestamptz is null or (p.created_at,p.id)>($3::timestamptz,$4::uuid)) '+
        'order by p.created_at,p.id limit 51',[status,centerId,after?.createdAt??null,after?.id??null]);
      const page=rows.slice(0,50);const last=page[page.length-1];
      return {items:page.map(p=>({...publicAck(p),centerName:p.center_name,base:p.base_location,proposal:p.proposal,
        decision:p.decision})),next:rows.length>50&&last?{createdAt:last.cursor_at,id:last.id}:null};
    });
  }
  async decide(user:AuthUser,proposalId:string,input:unknown){
    this.guard();validateId(proposalId);
    const decision=normalizeEntranceDecision(input);
    if(!decision)throw bad('entrance_review','Укажите решение, основание проверки и подтверждение');
    return this.db.tx(async q=>{
      await actor(q,user,true);
      const hint=await q.one<{center_id:string|null;directory_id?:string|null}>('select '+(this.directoryEnabled?'center_id,directory_id':'center_id')+' from sto_entrance_corrections where id=$1',[proposalId]);
      const targetId=hint?.center_id??hint?.directory_id;
      if(!targetId)throw notFound();
      const kind=this.target(targetId);
      // Same lock order as submission and existing catalog changes.
      const target=await this.lockTarget(q,targetId,kind);
      const p=await q.one<CorrectionRow>('select * from sto_entrance_corrections where id=$1 for update',[proposalId]);
      if(!target||!p||p[kind]!==targetId)throw notFound();
      const c=target.site;
      if(target.ownerId===user.id||p.reporter_id===user.id)throw forbidden('Нельзя проверять собственное предложение или СТО');
      if(p.status!=='pending')throw conflict('entrance_decided','Решение уже записано; обновите очередь');
      let status:CorrectionStatus=decision.decision==='approve'?'approved':'rejected';
      let recorded:CorrectionRow['decision']=decision;
      if(decision.decision==='approve'){
        if(!target.visible||target.fingerprint!==p.base_fingerprint){
          status='stale';recorded={decision:'stale',note:'Карточка СТО изменилась после подачи предложения'};
        }else{
          if(typeof c.address!=='string'||c.address.trim().length<8)throw bad('entrance_address','Сначала проверьте фактический адрес СТО');
          if(sameEntrancePoint(decision.point,normalizeEntrancePoint({lat:c.lat,lng:c.lng})))
            throw bad('entrance_no_change','Новая точка совпадает с текущей');
          if(decision.reference===p.proposal.reference)
            throw bad('entrance_independent_proof','Необходимо независимое основание проверки, а не только сообщение клиента');
          if(kind==='directory_id'){
            await applyDirectoryEntrance(q,c as DirectoryEntranceSnapshot,decision,user.id);
          }else{
          // Canonical existing location verification and explicit owner consent:
          // correction can never auto-publish the yellow public map point.
          await q.query('update service_centers set lat=$2,lng=$3,public_map_location_verified_at=now(),'+
            'public_map_opt_in=false,public_map_opted_at=null where id=$1',[c.id,decision.point.lat,decision.point.lng]);
          await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4::jsonb)',
            [user.id,'service.public_location.verify',c.id,JSON.stringify({kind:decision.source,reference:decision.reference,
              address:c.address,lat:decision.point.lat,lng:decision.point.lng,confirmed:true,correctionId:p.id})]);
          }
        }
      }
      const updated=await q.one<CorrectionRow>(
        "update sto_entrance_corrections set status=$2,decision=$3::jsonb,reviewer_id=$4,decided_at=now() where id=$1 and status='pending' returning *",
        [p.id,status,JSON.stringify(recorded),user.id]);
      if(!updated)throw conflict('entrance_decided','Решение уже записано');
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4::jsonb)',
        [user.id,'service.entrance_correction.decide',kind==='directory_id'?p.id:c.id,JSON.stringify({correctionId:p.id,targetKind:kind==='directory_id'?'directory':'partner',targetId:c.id,status,
          before:base(c),after:status==='approved'&&decision.decision==='approve'?{...base(c),...decision.point}:base(c)})]);
      return publicAck(updated);
    });
  }
}
