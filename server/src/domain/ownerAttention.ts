// #338: read-only projection of already authorized, normalized source records.
// Internal use only; source adapters must verify identity, freshness and ACL.
// No persistent queue, invented priority, cross-source merge, or side effects.
export const attentionSources = ['disputes','order_sla','payment_reconciliation','payout_reconciliation','partner_verification','regional_shortage','technical_risk','manual_intervention','invoice_document_review'] as const;
export type AttentionSource = typeof attentionSources[number];
type Priority = 'critical'|'high'|'normal'|'low';
type Coverage = 'complete'|'partial'|'unavailable';
export type AttentionRecord = {
  id: string; state:'open'|'deferred'|'resolved'; priority:Priority;
  appearedAt:number; updatedAt:number; dueAt:number|null;
};
export type AttentionSnapshot = {source:AttentionSource; coverage:Coverage; records:readonly AttentionRecord[]};
type AttentionItem = AttentionRecord & {source:AttentionSource};
const rank:Record<Priority,number> = {critical:0,high:1,normal:2,low:3};
const validTime=(x:number)=>Number.isSafeInteger(x)&&x>=0&&x<=8640000000000000;
const same=(a:AttentionRecord,b:AttentionRecord)=>a.state===b.state&&a.priority===b.priority&&a.appearedAt===b.appearedAt&&a.dueAt===b.dueAt;
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
export function projectOwnerAttention(snapshots:readonly AttentionSnapshot[], asOf:number){
  if(!validTime(asOf))throw new Error('Invalid attention clock');
  const supplied=new Map<AttentionSource,AttentionSnapshot>();
  for(const s of snapshots){
    if(!attentionSources.includes(s.source)||supplied.has(s.source))throw new Error('Invalid or duplicate attention source');
    supplied.set(s.source,s);
  }
  const items:AttentionItem[]=[];
  const sources=attentionSources.map(source=>{
    const s=supplied.get(source);
    let coverage:Coverage=s?.coverage??'unavailable';
    if(!['complete','partial','unavailable'].includes(coverage))throw new Error('Invalid source coverage');
    const latest=new Map<string,{record:AttentionRecord;conflict:boolean}>();
    for(const r of coverage==='unavailable'?[]:s?.records??[]){
      if(!/^[a-zA-Z0-9_-]{1,100}$/.test(r.id)||!Object.hasOwn(rank,r.priority)||
        !['open','deferred','resolved'].includes(r.state)||!validTime(r.appearedAt)||
        !validTime(r.updatedAt)||r.appearedAt>r.updatedAt||r.updatedAt>asOf||
        (r.dueAt!==null&&!validTime(r.dueAt))){
        coverage='partial';continue;
      }
      const record:AttentionRecord={id:r.id,state:r.state,priority:r.priority,appearedAt:r.appearedAt,updatedAt:r.updatedAt,dueAt:r.dueAt};
      const old=latest.get(r.id);
      if(!old||record.updatedAt>old.record.updatedAt)latest.set(r.id,{record,conflict:false});
      else if(record.updatedAt===old.record.updatedAt&&!same(old.record,record))old.conflict=true;
    }
    let open=0,deferred=0,overdue=0;
    for(const {record,conflict} of latest.values()){
      if(conflict){coverage='partial';continue;}
      if(record.state==='resolved')continue;
      if(record.state==='open')open++;else deferred++;
      if(record.dueAt!==null&&record.dueAt<asOf)overdue++;
      items.push({...record,source});
    }
    return {source,coverage,observed:coverage==='unavailable'?null:{open,deferred,overdue}};
  });
  items.sort((a,b)=>Number(a.state==='deferred')-Number(b.state==='deferred')||
    rank[a.priority]-rank[b.priority]||
    (a.dueAt??Infinity)-(b.dueAt??Infinity)||a.appearedAt-b.appearedAt||
    cmp(a.source,b.source)||cmp(a.id,b.id));
  return {asOf,complete:sources.every(s=>s.coverage==='complete'),sources,items};
}
