import { randomUUID } from 'node:crypto';
import type { Db, Queryable } from '../db/index.ts';
import type { AuthUser } from '../http/router.ts';
import { bad, conflict, forbidden, notFound } from '../http/router.ts';
import { config } from '../config.ts';
import { buildEcuSnapshot, readEcuSnapshot, snapshotDigest } from '../domain/techbaseEcuIndex.ts';
import { sha256 } from '../util.ts';

type State={generation:number;active_id:string|null};
type Snapshot={id:string;author_id:string;payload:unknown;payload_digest:string;created_at:Date};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function id(v:string){if(!uuid.test(v))throw bad('invalid_id');return v.toLowerCase();}
function generation(v:number){if(!Number.isSafeInteger(v)||v<0||v>=2147483647)throw bad('invalid_generation');return v;}
function reason(v:string){const s=v.trim();if(s.length<10||s.length>500)throw bad('review_reason');return s;}

export class TechbaseEcuIndexAdmin {
  constructor(private db:Db,private now:()=>Date=()=>new Date()){}
  private today(){return this.now().toISOString().slice(0,10);}
  private async staff(q:Queryable,actor:AuthUser,token:string){
    if(!token||config.sandboxInstance||this.db.driver!=='pg'||!actor.roles.includes('admin'))throw forbidden();
    const u=await q.one<{phone:string;roles:string[];status:string;admin_preview_until:Date|null}>(
      `select u.phone,u.roles,u.status,u.admin_preview_until from users u join sessions s on s.user_id=u.id
        where u.id=$1 and s.token_hash=$2 and s.expires_at>now() for share of s,u`,[actor.id,sha256(token)]);
    if(!u||u.status!=='active'||u.admin_preview_until!==null||!u.roles.includes('admin')||u.roles.includes('moderator')||
      config.adminPhones.length!==1||!config.adminPhones.includes(u.phone)||u.phone!==actor.phone||
      JSON.stringify([...u.roles].sort())!==JSON.stringify([...actor.roles].sort()))throw forbidden();
  }
  private async state(q:Queryable, lock=false){
    const s=await q.one<State>('select generation,active_id from techbase_ecu_index_state where singleton=true'+(lock?' for update':''));
    if(!s)throw Error('ecu_index_state_missing');return s;
  }
  async available(actor:AuthUser,token:string):Promise<boolean>{
    try{return await this.db.tx(async q=>{await this.staff(q,actor,token);await this.state(q);return true;});}
    catch{return false;}
  }
  async preview(actor:AuthUser,token:string,raw:unknown){
    return this.db.tx(async q=>{
      await this.staff(q,actor,token);
      const state=await this.state(q);
      try{
        const snapshot=buildEcuSnapshot(raw,this.today());
        return {snapshot,digest:snapshotDigest(snapshot),generation:state.generation,activeId:state.active_id};
      }catch{throw bad('invalid_ecu_snapshot','Проверьте номера, источники и права на материалы');}
    });
  }
  async submit(actor:AuthUser,token:string,requestId:string,raw:unknown,expectedDigest:string){
    return this.db.tx(async q=>{
      await this.staff(q,actor,token);
      let snapshot;
      try{snapshot=buildEcuSnapshot(raw,this.today());}catch{throw bad('invalid_ecu_snapshot','Проверьте номера, источники и права на материалы');}
      const hash=snapshotDigest(snapshot),request=id(requestId),candidate=randomUUID();
      if(hash!==expectedDigest)throw conflict('preview_changed','Повторите предпросмотр');
      const saved=await q.one<{id:string;payload_digest:string}>(
        'insert into techbase_ecu_snapshots(id,request_id,author_id,payload,payload_digest) values($1,$2,$3,$4::jsonb,$5) on conflict(author_id,request_id) do nothing returning id,payload_digest',
        [candidate,request,actor.id,JSON.stringify(snapshot),hash]);
      if(!saved){
        const previous=await q.one<{id:string;payload_digest:string}>('select id,payload_digest from techbase_ecu_snapshots where author_id=$1 and request_id=$2',[actor.id,request]);
        if(!previous||previous.payload_digest!==hash)throw conflict('request_reused');
        return {id:previous.id,digest:hash};
      }
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [actor.id,'techbase.ecu_snapshot_draft',saved.id,{digest:hash,count:snapshot.rows.length}]);
      return {id:saved.id,digest:hash};
    });
  }
  async list(actor:AuthUser,token:string,offset:number){
    if(!Number.isSafeInteger(offset)||offset<0||offset>10000)throw bad('invalid_offset');
    return this.db.tx(async q=>{
      await this.staff(q,actor,token);
      const state=await this.state(q,true);
      const rows=await q.query(
        'select s.id,s.author_id,s.payload_digest,s.created_at, jsonb_array_length(s.payload->\'rows\') as row_count, exists(select 1 from techbase_ecu_index_events e where e.snapshot_id=s.id and e.action=\'publish\') as published from techbase_ecu_snapshots s order by s.created_at desc,s.id limit 51 offset $1',[offset]);
      return {generation:state.generation,activeId:state.active_id,items:rows.slice(0,50),nextOffset:rows.length>50?offset+50:null};
    });
  }
  async detail(actor:AuthUser,token:string,snapshotId:string){
    return this.db.tx(async q=>{
      await this.staff(q,actor,token);
      const state=await this.state(q,true);
      const s=await q.one<Snapshot>('select id,author_id,payload,payload_digest,created_at from techbase_ecu_snapshots where id=$1',[id(snapshotId)]);
      if(!s)throw notFound();
      const events=await q.query('select generation,action,actor_id,reason,created_at from techbase_ecu_index_events where snapshot_id=$1 or previous_id=$1 order by generation',[s.id]);
      return {generation:state.generation,activeId:state.active_id,id:s.id,authorId:s.author_id,digest:s.payload_digest,
        snapshot:readEcuSnapshot(s.payload,s.payload_digest,this.today()),events};
    });
  }
  async revoke(actor:AuthUser,token:string,input:{id:string;expectedGeneration:number;reason:string}){
    return this.db.tx(async q=>{
      await this.staff(q,actor,token);
      const state=await this.state(q,true);
      if(state.generation!==generation(input.expectedGeneration)||state.active_id!==id(input.id))throw conflict('index_changed');
      return this.revokeActive(q,actor,state,state.active_id,reason(input.reason));
    });
  }
  private async revokeActive(q:Queryable,actor:AuthUser,state:State,snapshotId:string,note:string){
    const next=state.generation+1;
    await q.query("insert into techbase_ecu_index_events(generation,snapshot_id,previous_id,action,actor_id,reason) values($1,$2,$2,'revoke',$3,$4)",
      [next,snapshotId,actor.id,note]);
    await q.query('update techbase_ecu_index_state set generation=$1,active_id=null where singleton=true',[next]);
    await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
      [actor.id,'techbase.ecu_snapshot_revoke',snapshotId,{generation:next,previousId:state.active_id,reason:note}]);
    return {generation:next,activeId:null};
  }
}
