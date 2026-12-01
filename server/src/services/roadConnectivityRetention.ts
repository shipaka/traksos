import type {Db,Queryable} from '../db/index.ts';

type Terminal='completed'|'cancelled';
type Order={id:string;status:string;completed_at:Date|string|null;cancelled_at:Date|string|null};
type LockedScope=Readonly<{orderId:string;status:Terminal;closedAt:string;policyVersion:string;cutoff:string}>;
export type RoadRetentionPolicy=Readonly<{
  version:string;retainMs:number;maximumAcceptedAgeMs:number;maxRowsPerOrder:number;
}>;
// The host must attest an approved retention schedule, no legal/support hold,
// and an irreversible ban on future new observations for this exact order.
// This is NOT inferred from the current status alone. No provider is installed.
export type RoadRetentionAuthority=(q:Queryable,scope:LockedScope)=>Promise<Readonly<{
  orderId:string;status:Terminal;closedAt:string;policyVersion:string;cutoff:string;
  irreversibleClosure:true;noHold:true;approved:true;
}>|null>;
type Result={status:'retained'|'purged';deleted:number};
const retained=():Result=>({status:'retained',deleted:0});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function ms(v:Date|string|null):number{
  return v===null?NaN:new Date(v).getTime();
}
export function validateRoadRetentionPolicy(p:RoadRetentionPolicy):boolean{
  return !!p&&typeof p.version==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(p.version)&&
    Number.isSafeInteger(p.retainMs)&&Number.isSafeInteger(p.maximumAcceptedAgeMs)&&
    p.maximumAcceptedAgeMs>0&&p.retainMs>p.maximumAcceptedAgeMs&&
    Number.isSafeInteger(p.maxRowsPerOrder)&&p.maxRowsPerOrder>0&&p.maxRowsPerOrder<=1000;
}
/** Internal, explicitly invoked maintenance candidate. No automatic registration. */
export class RoadConnectivityRetention{
  private readonly policy:RoadRetentionPolicy;
  constructor(private readonly db:Db,policy:RoadRetentionPolicy,
    private readonly authorize:RoadRetentionAuthority){
    if(db.driver!=='pg'||!validateRoadRetentionPolicy(policy)||typeof authorize!=='function')
      throw new Error('Invalid road retention configuration');
    this.policy={...policy};
  }
  async purgeOrder(orderId:string):Promise<Result>{
    if(typeof orderId!=='string'||!UUID.test(orderId))throw new Error('Invalid order');
    return this.db.tx(async q=>{
      // Same canonical order lock as record/share/receipt. Never partially
      // delete history: exposing an earlier latest note must be impossible.
      const o=await q.one<Order>('select id,status,completed_at,cancelled_at from orders where id=$1 for update',[orderId]);
      if(!o||o.id!==orderId||(o.status!=='completed'&&o.status!=='cancelled'))return retained();
      const closed=ms(o.status==='completed'?o.completed_at:o.cancelled_at);
      const clock=await q.one<{now:Date|string}>('select clock_timestamp() as now');
      const now=clock?ms(clock.now):NaN;
      const cutoff=now-this.policy.retainMs;
      if(!Number.isFinite(closed)||!Number.isFinite(cutoff)||closed>=cutoff||
        !Number.isFinite(new Date(cutoff).getTime()))return retained();
      const scope:LockedScope=Object.freeze({orderId,status:o.status,closedAt:new Date(closed).toISOString(),
        policyVersion:this.policy.version,cutoff:new Date(cutoff).toISOString()});
      const rows=await q.query<{request_id:string;observed_at:Date|string;recorded_at:Date|string}>(`
        select request_id,observed_at,recorded_at from road_connectivity_notes
        where order_id=$1 order by account_id,request_id limit $2 for update`,
        [orderId,this.policy.maxRowsPerOrder+1]);
      if(!rows.length||rows.length>this.policy.maxRowsPerOrder)return retained();
      if(rows.some(n=>!UUID.test(n.request_id)||!Number.isFinite(ms(n.observed_at))||
        !Number.isFinite(ms(n.recorded_at))||ms(n.observed_at)>=cutoff||ms(n.recorded_at)>=cutoff))return retained();
      if(await q.one('select 1 from road_connectivity_sharing where order_id=$1 and revoked_at is null limit 1',[orderId]))
        return retained();
      // Must take any required hold/authority locks in this transaction;
      // callback must be repeatable and side-effect-free on Db.tx retry.
      const proof=await this.authorize(q,scope);
      if(!proof||proof.approved!==true||proof.noHold!==true||proof.irreversibleClosure!==true||
        proof.orderId!==scope.orderId||proof.status!==scope.status||proof.closedAt!==scope.closedAt||
        proof.policyVersion!==scope.policyVersion||proof.cutoff!==scope.cutoff)return retained();
      const deleted=await q.query<{request_id:string}>('delete from road_connectivity_notes where order_id=$1 returning request_id',[orderId]);
      if(deleted.length!==rows.length)throw new Error('Road note retention count changed');
      // Consent rows cascade via existing FK. No orders, other history or
      // balances are changed. Return counts only after transaction commit.
      return {status:'purged',deleted:deleted.length};
    });
  }
}
