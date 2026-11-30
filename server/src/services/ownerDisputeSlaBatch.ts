import type {Db} from '../db/index.ts';
import {validateDisputeSlaPolicy,type DisputeSlaPolicy} from '../domain/ownerDisputeSla.ts';
import {materializeDisputeSlaNotices,type OwnerDisputeNoticePolicy} from './ownerDisputeSlaNotice.ts';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_BATCH=50;
export type OwnerDisputeBatchPolicy={enabled:boolean;recipientId:string;sla:DisputeSlaPolicy;batchSize:number};
export type BatchResult={
  status:'disabled'|'busy'|'advanced'|'cycle_end'|'recipient_unavailable'|'failed';
  scanned:number;created:number;existing:number;sourceClosed:number;cursor:string|null;
};
type Dependencies={
  page:(after:string|null,limit:number)=>Promise<string[]>;
  recipientAvailable:()=>Promise<boolean>;
  materialize:(policy:OwnerDisputeNoticePolicy,id:string)=>ReturnType<typeof materializeDisputeSlaNotices>;
};
/** In-process bounded worker. One tick does at most batchSize case transactions.
 * The keyset cursor is a traversal checkpoint, not a financial or source snapshot.
 * Restarting begins another cycle; the durable notice receipts are authoritative.
 * Only one instance per process should be constructed by trusted composition. */
export function createOwnerDisputeBatch(deps:Dependencies,config?:OwnerDisputeBatchPolicy){
  let cursor:string|null=null,busy=false;
  const enabled=config?.enabled===true;
  let policy:OwnerDisputeNoticePolicy|undefined;
  let size=0;
  if(enabled){
    if(!config||!uuid.test(config.recipientId)||!Number.isInteger(config.batchSize)||config.batchSize<1||config.batchSize>MAX_BATCH)
      throw Error('Invalid dispute batch policy');
    // Clone trusted config so subsequent caller mutation cannot change scope.
    const sla=structuredClone(config.sla);
    validateDisputeSlaPolicy(sla);
    policy={recipientId:config.recipientId,sla};
    size=config.batchSize;
  }
  async function tick():Promise<BatchResult>{
    const result:BatchResult={status:'disabled',scanned:0,created:0,existing:0,sourceClosed:0,cursor};
    if(!enabled||!policy)return result;
    if(busy)return {...result,status:'busy'};
    busy=true;
    try{
      if(!await deps.recipientAvailable())return {...result,status:'recipient_unavailable'};
      const ids=await deps.page(cursor,size+1);
      if(!Array.isArray(ids)||ids.length>size+1||
        ids.some((id,i)=>!uuid.test(id)||(i>0&&ids[i-1]>=id)||(i===0&&cursor!==null&&id<=cursor)))
        throw Error('Invalid dispute batch page');
      for(const id of ids.slice(0,size)){
        const observed=await deps.materialize(policy,id);
        if(observed.status==='recipient_unavailable')return {...result,status:'recipient_unavailable',cursor};
        if(observed.status==='source_not_open')result.sourceClosed++;
        else if(observed.status==='observed'){
          result.created+=observed.created;result.existing+=observed.existing;
        }else throw Error('Invalid materialization outcome');
        // A failed/ambiguous transaction never advances this checkpoint.
        result.scanned++;cursor=id;
      }
      if(ids.length<=size){
        cursor=null;
        return {...result,status:'cycle_end',cursor};
      }
      return {...result,status:'advanced',cursor};
    }catch{
      // Do not leak raw SQL or recipient/case metadata into logs.
      // No automatic tight retry: the caller controls cadence.
      return {...result,status:'failed',cursor};
    }finally{busy=false;}
  }
  return {tick};
}

export function createPgOwnerDisputeBatch(db:Db,config?:OwnerDisputeBatchPolicy){
  if(config?.enabled===true&&db.driver!=='pg')throw Error('Owner dispute batch requires PostgreSQL');
  const recipient=config?.recipientId;
  return createOwnerDisputeBatch({
    async recipientAvailable(){
      return !!await db.one("select id from users where id=$1 and status='active' and deleted_at is null and 'admin'=any(roles) and admin_preview_until is null",[recipient]);
    },
    async page(after,limit){
      const rows=await db.query<{id:string}>(
        "select id::text as id from mod_cases where kind='dispute' and status='open' and ($1::uuid is null or id>$1::uuid) order by id limit $2",
        [after,limit]);
      return rows.map(r=>r.id);
    },
    materialize:(policy,id)=>materializeDisputeSlaNotices(db,policy,id),
  },config);
}
