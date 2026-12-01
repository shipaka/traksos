import { readSnapshotRows,type IndexRow,type IndexDetail } from './techbaseEcuAdminView.ts';
type Obj=Record<string,unknown>;
const obj=(x:unknown):x is Obj=>!!x&&typeof x==='object'&&!Array.isArray(x);
export const reviewUuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
const hash=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const int=(x:unknown,max=2147483647):x is number=>typeof x==='number'&&Number.isInteger(x)&&x>=0&&x<=max;
const date=(x:unknown):x is string=>typeof x==='string'&&x.length<=40&&Number.isFinite(Date.parse(x));
export type ReviewState='pending'|'approved'|'rejected'|'withdrawn';
const state=(x:unknown):x is ReviewState=>x==='pending'||x==='approved'||x==='rejected'||x==='withdrawn';
export type ReviewTask={id:string;digest:string;revision:number;expiresAt:string;state:'pending'|'approved'};
export type QueueItem=ReviewTask&{snapshotId:string};
export type ReviewDetail=ReviewTask&{rows:IndexRow[]};
export type AdminReviewStatus={snapshotId:string;digest:string;generation:number;activeId:string|null;
  task:{id:string;reviewerId:string;state:ReviewState;revision:number;expiresAt:string}|null;
  eligibleRows:number;totalRows:number;canAssign:boolean;canPublish:boolean};
function task(x:unknown):ReviewTask|null{
  if(!obj(x)||!reviewUuid(x.id)||!hash(x.digest)||!date(x.expiresAt)||
    !((x.state==='pending'&&x.revision===1)||(x.state==='approved'&&x.revision===2)))return null;
  return {id:x.id,digest:x.digest,expiresAt:x.expiresAt,state:x.state as ReviewTask['state'],revision:x.revision as number};
}
export function readReviewQueue(x:unknown,offset:number){
  if(!obj(x)||!Array.isArray(x.items)||x.items.length>50||
    !(x.nextOffset===null||(x.nextOffset===offset+50&&x.items.length===50)))return null;
  const items:QueueItem[]=[],seen=new Set<string>();
  for(const item of x.items){
    const t=task(item);
    if(!t||!obj(item)||!reviewUuid(item.snapshotId)||seen.has(t.id))return null;
    seen.add(t.id);items.push({...t,snapshotId:item.snapshotId});
  }
  return {items,nextOffset:x.nextOffset as number|null};
}
export function readReviewDetail(x:unknown,expected:QueueItem):ReviewDetail|null{
  const t=task(x);
  if(!t||!obj(x)||t.id!==expected.id||t.digest!==expected.digest||t.revision!==expected.revision||t.state!==expected.state)return null;
  const rows=readSnapshotRows(x.snapshot);return rows?{...t,rows}:null;
}
export function readAdminReviewStatus(x:unknown,d:IndexDetail):AdminReviewStatus|null{
  if(!obj(x)||x.snapshotId!==d.id||x.digest!==d.digest||x.generation!==d.generation||x.activeId!==d.activeId||
    !int(x.totalRows,1000)||x.totalRows!==d.rows?.length||!int(x.eligibleRows,x.totalRows)||
    typeof x.canAssign!=='boolean'||typeof x.canPublish!=='boolean')return null;
  let t:AdminReviewStatus['task']=null;
  if(x.task!==null){
    const a=x.task;
    if(!obj(a)||!reviewUuid(a.id)||!reviewUuid(a.reviewerId)||!state(a.state)||!date(a.expiresAt)||
      !int(a.revision)||a.revision<1)return null;
    t={id:a.id,reviewerId:a.reviewerId,state:a.state,revision:a.revision,expiresAt:a.expiresAt};
  }
  if(x.canAssign&&(t||d.events.length)||x.canPublish&&(!t||t.state!=='approved'||t.revision!==2||x.eligibleRows!==x.totalRows||d.events.length))return null;
  return {snapshotId:d.id,digest:d.digest,generation:d.generation,activeId:d.activeId,task:t,
    eligibleRows:x.eligibleRows,totalRows:x.totalRows,canAssign:x.canAssign,canPublish:x.canPublish};
}
export const reviewReason=(s:string)=>s.trim().length>=10&&s.trim().length<=500;
export function reviewDecision(t:ReviewDetail,action:'approve'|'reject'|'withdraw',reason:string,now=Date.now()){
  if(!reviewReason(reason)||Date.parse(t.expiresAt)<=now||(action!=='withdraw'&&t.state!=='pending'))return null;
  const base={id:t.id,expectedRevision:t.revision,reason:reason.trim()};
  return action==='withdraw'?base:{...base,digest:t.digest,approve:action==='approve'};
}
export function reviewAck(x:unknown,t:ReviewTask,action:'approve'|'reject'|'withdraw'){
  return obj(x)&&x.id===t.id&&x.revision===t.revision+1&&x.state===({approve:'approved',reject:'rejected',withdraw:'withdrawn'}[action]);
}
