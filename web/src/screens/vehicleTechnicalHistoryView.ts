import {decodeHistoryPostingDetails,type PostingDetails} from './vehicleHistoryPostingView.ts';
import {componentHistoryPath,type ComponentReportScope} from './fleetComponentReplacementView.ts';
type Coverage='complete'|'partial'|'unavailable';
type WorkKind='internal_repair'|'external_repair';
type Work={workKey:string;kind:WorkKind;repairId:string;finishedAtMs:number;confirmedAtMs:number;summary:string;
  materials:{skuId:string;issueId:string;quantity:number}[]|null;
  postingRefs:{source:'ledger_entries'|'service_payment_events';operationId:string}[]};
type Change={eventId:string;componentId:string;label:string;article:string|null;serial:string|null;
  kind:'installed'|'removed'|'repositioned';atMs:number;odometerKm:number|null;fromPosition:string|null;toPosition:string|null;
  sourceType:WorkKind|'inspection';workKey:string|null};
type Cycle={componentId:string;label:string;installationEventId:string;revisionId:string;finishedAtMs:number;
  confirmedAtMs:number;baselineKm:number|null;workKey:string};
export type TechnicalReport={asOfMs:number;postingDetails?:PostingDetails;coverage:Record<'internal'|'external'|'components'|'cycles'|'postings',Coverage>;
  works:Work[];componentChanges:Change[];serviceCycles:Cycle[]};
export type TechnicalHistoryView={status:'unavailable'}|{status:'available';report:TechnicalReport};
export type HistoryFilter='all'|'work'|'components'|'service'|'materials'|'expenses';
export type HistoryRow={type:'work';key:string;atMs:number;work:Work}|{type:'component';key:string;atMs:number;change:Change}|
  {type:'cycle';key:string;atMs:number;cycle:Cycle};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const text=(v:unknown,max=200):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const uint=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const stamp=(v:unknown):v is number=>uint(v)&&v<=8640000000000000;
const kind=(v:unknown):v is WorkKind=>v==='internal_repair'||v==='external_repair';
const coverage=(v:unknown):v is Coverage=>v==='complete'||v==='partial'||v==='unavailable';
const pos=(v:unknown):v is string|null=>v===null||(text(v,120)&&/^[A-Z0-9][A-Z0-9_.:/ -]*$/.test(v));
const workKey=(k:string,id:string)=>JSON.stringify([k,id]);
function validWorkKey(v:unknown,expected?:WorkKind):v is string{
  if(typeof v!=='string'||v.length>100)return false;
  try{const a=JSON.parse(v);return Array.isArray(a)&&a.length===2&&kind(a[0])&&(!expected||expected===a[0])&&uuid(a[1])&&workKey(a[0],a[1])===v;}catch{return false;}
}
export function technicalHistoryPath(s:ComponentReportScope){
  return componentHistoryPath(s)?.replace('/component-replacements?','/technical-history?')??null;
}
export function decodeTechnicalHistory(v:unknown,s:ComponentReportScope):TechnicalHistoryView|null{
  if(!technicalHistoryPath(s)||!obj(v))return null;
  if(v.status==='unavailable')return v.report===null?{status:'unavailable'}:null;
  if(v.status!=='available'||!obj(v.report))return null;
  const r=v.report;
  if(r.organizationId!==s.organizationId||r.vehicleId!==s.vehicleId||r.fromMs!==s.fromMs||r.toMs!==s.toMs||
    !stamp(r.asOfMs)||r.asOfMs<s.toMs||r.costTotalsCalculated!==false||r.materialsProveInstallation!==false||
    r.roadworthinessAssessed!==false||!obj(r.coverage)||!Array.isArray(r.works)||r.works.length>10000||
    !Array.isArray(r.componentChanges)||r.componentChanges.length>320000||!Array.isArray(r.serviceCycles)||r.serviceCycles.length>20000)return null;
  const c=r.coverage;
  if(!coverage(c.internal)||!coverage(c.external)||!coverage(c.components)||!coverage(c.cycles)||!coverage(c.postings)||
    c.components==='partial'||(c.components==='unavailable'&&(r.componentChanges.length||r.serviceCycles.length))||
    (c.cycles==='unavailable'&&r.serviceCycles.length))return null;
  const asOfMs=r.asOfMs,within=(t:unknown):t is number=>stamp(t)&&t>=s.fromMs&&t<s.toMs;
  const works:Work[]=[],byWork=new Map<string,Work>(),issues=new Set<string>(),postings=new Set<string>();
  for(const w of r.works){
    if(!obj(w)||!kind(w.kind)||!uuid(w.repairId)||w.workKey!==workKey(w.kind,w.repairId)||byWork.has(w.workKey as string)||
      !within(w.finishedAtMs)||!stamp(w.confirmedAtMs)||w.confirmedAtMs<w.finishedAtMs||w.confirmedAtMs>asOfMs||!text(w.summary,4000)||
      (w.kind==='internal_repair'?(c.internal==='unavailable'||!Array.isArray(w.materials)||w.materials.length>200):
        (c.external==='unavailable'||w.materials!==null))||!Array.isArray(w.postingRefs)||w.postingRefs.length>10000||
      (c.postings==='unavailable'&&w.postingRefs.length))return null;
    const materials:Work['materials']=w.materials===null?null:[];
    for(const m of (Array.isArray(w.materials)?w.materials:[])){
      if(!obj(m)||!uuid(m.skuId)||!uuid(m.issueId)||!uint(m.quantity)||m.quantity<1||m.quantity>1000000)return null;
      const k=JSON.stringify([m.skuId,m.issueId]);if(issues.has(k))return null;issues.add(k);
      materials!.push({skuId:m.skuId,issueId:m.issueId,quantity:m.quantity});
    }
    const refs:Work['postingRefs']=[];
    for(const p of w.postingRefs){
      if(!obj(p)||(p.source!=='ledger_entries'&&p.source!=='service_payment_events')||!text(p.operationId,200))return null;
      const k=workKey(p.source,p.operationId);if(postings.has(k)||postings.size>=10000)return null;
      postings.add(k);refs.push({source:p.source,operationId:p.operationId});
    }
    const row:Work={workKey:w.workKey as string,kind:w.kind,repairId:w.repairId,finishedAtMs:w.finishedAtMs,
      confirmedAtMs:w.confirmedAtMs,summary:w.summary,materials,postingRefs:refs};
    works.push(row);byWork.set(row.workKey,row);
  }
  const changes:Change[]=[],changeKeys=new Set<string>();
  for(const x of r.componentChanges){
    if(!obj(x)||!uuid(x.eventId)||!uuid(x.componentId)||!text(x.label)||
      !(x.article===null||text(x.article))||!(x.serial===null||text(x.serial))||
      !within(x.atMs)||(x.odometerKm!==null&&!uint(x.odometerKm))||!pos(x.fromPosition)||!pos(x.toPosition)||
      (x.kind!=='installed'&&x.kind!=='removed'&&x.kind!=='repositioned')||
      (x.sourceType!=='inspection'&&!kind(x.sourceType)))return null;
    if(x.kind==='installed'?(x.fromPosition!==null||x.toPosition===null):
      x.kind==='removed'?(x.fromPosition===null||x.toPosition!==null):
      (x.fromPosition===null||x.toPosition===null||x.fromPosition===x.toPosition))return null;
    if(x.workKey!==null&&(!kind(x.sourceType)||!validWorkKey(x.workKey,x.sourceType)))return null;
    const k=JSON.stringify([x.eventId,x.componentId]);if(changeKeys.has(k))return null;changeKeys.add(k);
    changes.push({eventId:x.eventId,componentId:x.componentId,label:x.label,article:x.article,serial:x.serial,
      kind:x.kind,atMs:x.atMs,odometerKm:x.odometerKm,fromPosition:x.fromPosition,toPosition:x.toPosition,
      sourceType:x.sourceType,workKey:x.workKey});
  }
  const cycles:Cycle[]=[],revisionIds=new Set<string>();
  for(const x of r.serviceCycles){
    if(!obj(x)||!uuid(x.componentId)||!uuid(x.installationEventId)||!uuid(x.revisionId)||revisionIds.has(x.revisionId)||!text(x.label)||
      !within(x.finishedAtMs)||!stamp(x.confirmedAtMs)||x.confirmedAtMs<x.finishedAtMs||x.confirmedAtMs>asOfMs||
      (x.baselineKm!==null&&!uint(x.baselineKm))||!validWorkKey(x.workKey))return null;
    const w=byWork.get(x.workKey);
    if(!w||w.finishedAtMs!==x.finishedAtMs||w.confirmedAtMs!==x.confirmedAtMs)return null;
    revisionIds.add(x.revisionId);cycles.push({componentId:x.componentId,label:x.label,installationEventId:x.installationEventId,
      revisionId:x.revisionId,finishedAtMs:x.finishedAtMs,confirmedAtMs:x.confirmedAtMs,baselineKm:x.baselineKm,workKey:x.workKey});
  }
  const report:TechnicalReport={asOfMs,coverage:{internal:c.internal,external:c.external,components:c.components,cycles:c.cycles,postings:c.postings},
    works,componentChanges:changes,serviceCycles:cycles};
  if(r.postingDetails!==undefined){const details=decodeHistoryPostingDetails(r.postingDetails,report,s.fromMs,s.toMs);if(!details)return null;report.postingDetails=details;}
  return {status:'available',report};
}
export function historyRows(r:TechnicalReport,filter:HistoryFilter,query:string):HistoryRow[]{
  const q=query.trim().toLocaleLowerCase('ru-RU'),match=(s:string)=>!q||s.toLocaleLowerCase('ru-RU').includes(q);
  const rows:HistoryRow[]=[];
  if(['all','work','materials','expenses'].includes(filter))for(const w of r.works){
    if(filter==='materials'&&!w.materials?.length||filter==='expenses'&&!w.postingRefs.length)continue;
    if(match(w.summary+' '+w.kind))rows.push({type:'work',key:'work:'+w.workKey,atMs:w.finishedAtMs,work:w});
  }
  if(filter==='all'||filter==='components')for(const c of r.componentChanges)
    if(match([c.label,c.article,c.serial,c.fromPosition,c.toPosition].filter(Boolean).join(' ')))
      rows.push({type:'component',key:'component:'+c.eventId+':'+c.componentId,atMs:c.atMs,change:c});
  if(filter==='all'||filter==='service')for(const c of r.serviceCycles)if(match(c.label))
    rows.push({type:'cycle',key:'cycle:'+c.revisionId,atMs:c.finishedAtMs,cycle:c});
  return rows.sort((a,b)=>b.atMs-a.atMs||a.key.localeCompare(b.key));
}
