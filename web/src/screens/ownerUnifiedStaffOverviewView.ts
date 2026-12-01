export const sourceLabels={disputes:'Споры',support:'Поддержка',verification:'Проверка исполнителей',
  paymentReview:'Проверка платежей, возвратов и выплат',invoiceReview:'Проверка счетов'} as const;
type Source=keyof typeof sourceLabels;
type Role='admin'|'moderator';
type Coverage='observed'|'partial'|'unavailable';
type Observation={coverage:Coverage;observedCount:number|null};
export type StaffOverview={role:Role;startedAt:string;finishedAt:string;rows:{source:Source;mine:Observation;fallback:Observation|null}[];
  escalation:null|{coverage:Coverage;observedOverdue:number|null;observedEscalation:number|null;observedUnassigned:number|null;asOf:number|null}};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const coverage=(v:unknown):v is Coverage=>v==='observed'||v==='partial'||v==='unavailable';
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=30;
const date=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
function decodeObservation(x:unknown):Observation{
  if(!object(x)||!coverage(x.coverage)||(x.coverage==='unavailable'?x.observedCount!==null:!count(x.observedCount)))
    throw Error('Invalid source observation');
  return {coverage:x.coverage,observedCount:x.observedCount as number|null};
}
export function decodeStaffOverview(x:unknown,role:Role):StaffOverview{
  if(!object(x)||x.role!==role||x.coverage!=='separate_source_observations'||x.atomicSnapshot!==false||x.notificationsSent!==false||
    x.perSourceLimit!==30||!date(x.startedAt)||!date(x.finishedAt)||Date.parse(x.finishedAt)<Date.parse(x.startedAt)||
    !Array.isArray(x.rows)||x.rows.length>5)throw Error('Invalid staff overview');
  const seen=new Set<string>();
  const rows=x.rows.map((r:unknown)=>{
    if(!object(r)||typeof r.source!=='string'||!Object.prototype.hasOwnProperty.call(sourceLabels,r.source)||seen.has(r.source))
      throw Error('Invalid or duplicate queue');
    const source=r.source as Source;
    if(role==='moderator'&&(source==='paymentReview'||source==='invoiceReview'||r.fallback!==null))throw Error('Invalid staff scope');
    if(role==='admin'&&r.fallback===null)throw Error('Missing fallback observation');
    seen.add(source);
    return {source,mine:decodeObservation(r.mine),fallback:r.fallback===null?null:decodeObservation(r.fallback)};
  });
  let escalation:StaffOverview['escalation']=null;
  if(x.escalation!==null){
    const e=x.escalation;
    if(role!=='admin'||!seen.has('disputes')||!object(e)||!coverage(e.coverage))throw Error('Invalid SLA scope');
    if(e.coverage==='unavailable'){
      if(e.observedOverdue!==null||e.observedEscalation!==null||e.observedUnassigned!==null||e.asOf!==null)throw Error('Invalid unavailable SLA');
    }else if(!count(e.observedOverdue)||!count(e.observedEscalation)||!count(e.observedUnassigned)||
      e.observedEscalation>e.observedOverdue||typeof e.asOf!=='number'||!Number.isFinite(e.asOf))throw Error('Invalid SLA observation');
    escalation={coverage:e.coverage,observedOverdue:e.observedOverdue as number|null,observedEscalation:e.observedEscalation as number|null,
      observedUnassigned:e.observedUnassigned as number|null,asOf:e.asOf as number|null};
  }
  return {role,startedAt:x.startedAt,finishedAt:x.finishedAt,rows,escalation};
}
export function formatObservation(x:Observation):string{
  return x.coverage==='unavailable'?'Недоступно':x.coverage==='partial'?'Наблюдается '+x.observedCount+' (неполные данные)':String(x.observedCount);
}
