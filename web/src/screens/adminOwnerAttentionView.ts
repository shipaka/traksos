export const attentionLabels={
  disputes:'Споры',order_sla:'Нарушения сроков заявок',payment_reconciliation:'Неопределённые платежи',
  payout_reconciliation:'Проблемные выплаты',partner_verification:'Проверка партнёров',
  regional_shortage:'Нехватка исполнителей',technical_risk:'Технические предупреждения',
  manual_intervention:'Операции требуют вмешательства',invoice_document_review:'Проверка счетов',
} as const;
type Source=keyof typeof attentionLabels;
export const attentionLinks:Partial<Record<Source,string>>={
  disputes:'#/admin/section/queue',order_sla:'#/admin/section/demand',
  payment_reconciliation:'#/admin/section/payments',payout_reconciliation:'#/admin/section/payments',
  partner_verification:'#/admin/section/verify',invoice_document_review:'#/admin/section/payments',
};
export const priorityLabels={critical:'Критический',high:'Высокий',normal:'Обычный',low:'Низкий'} as const;
type Priority=keyof typeof priorityLabels;
type Coverage='complete'|'partial'|'unavailable';
type Counts={open:number;deferred:number;overdue:number};
type Item={source:Source;id:string;state:'open'|'deferred';priority:Priority;appearedAt:number;updatedAt:number;dueAt:number|null};
type SourceSummary={source:Source;coverage:Coverage;observed:Counts|null};
export type AttentionView={asOf:number;complete:boolean;sources:SourceSummary[];items:Item[]};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const source=(v:unknown):v is Source=>typeof v==='string'&&Object.hasOwn(attentionLabels,v);
const priority=(v:unknown):v is Priority=>typeof v==='string'&&Object.hasOwn(priorityLabels,v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=200;
const fail=():never=>{throw new Error('Некорректная сводка очереди');};
export function attentionEnabled(v:unknown){return obj(v)&&Object.keys(v).length===1&&v.enabled===true;}
export function decodeOwnerAttention(v:unknown):AttentionView{
  if(!obj(v)||!time(v.asOf)||typeof v.complete!=='boolean'||!Array.isArray(v.sources)||
    v.sources.length!==Object.keys(attentionLabels).length||!Array.isArray(v.items)||v.items.length>1800)return fail();
  const asOf=v.asOf,seen=new Set<Source>(),sources:SourceSummary[]=[],items:Item[]=[];
  for(const s of v.sources){
    if(!obj(s)||!source(s.source)||seen.has(s.source)||!['complete','partial','unavailable'].includes(s.coverage as string))return fail();
    seen.add(s.source);
    const coverage=s.coverage as Coverage;
    if(coverage==='unavailable'){
      if(s.observed!==null)return fail();
      sources.push({source:s.source,coverage,observed:null});continue;
    }
    const c=s.observed;
    if(!obj(c)||!count(c.open)||!count(c.deferred)||!count(c.overdue)||c.open+c.deferred>200||c.overdue>c.open+c.deferred)return fail();
    sources.push({source:s.source,coverage,observed:{open:c.open,deferred:c.deferred,overdue:c.overdue}});
  }
  const ids=new Set<string>();
  for(const r of v.items){
    if(!obj(r)||!source(r.source)||typeof r.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(r.id)||
      !priority(r.priority)||(r.state!=='open'&&r.state!=='deferred')||
      !time(r.appearedAt)||!time(r.updatedAt)||r.appearedAt>r.updatedAt||r.updatedAt>asOf||
      (r.dueAt!==null&&!time(r.dueAt)))return fail();
    const key=r.source+':'+r.id;
    if(ids.has(key))return fail();ids.add(key);
    items.push({source:r.source,id:r.id,state:r.state,priority:r.priority,appearedAt:r.appearedAt,updatedAt:r.updatedAt,dueAt:r.dueAt as number|null});
  }
  for(const s of sources){
    const rows=items.filter(i=>i.source===s.source);
    if(s.observed===null){if(rows.length)return fail();continue;}
    if(rows.filter(i=>i.state==='open').length!==s.observed.open||
      rows.filter(i=>i.state==='deferred').length!==s.observed.deferred||
      rows.filter(i=>i.dueAt!==null&&i.dueAt<asOf).length!==s.observed.overdue)return fail();
  }
  if(v.complete!==sources.every(s=>s.coverage==='complete'))return fail();
  return {asOf,complete:v.complete,sources,items};
}
