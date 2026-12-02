export type VehicleScope={organizationId:string;vehicleId:string};
export type RepairScope=VehicleScope&{repairId:string};
export const repairLabels={planned:'Запланирован',in_progress:'В работе',awaiting_confirmation:'Ожидает подтверждения',confirmed:'Подтверждён',cancelled:'Отменён'} as const;
export type State=keyof typeof repairLabels;
export type RepairSummary={scope:RepairScope;state:State;version:number;description:string;plannedEndMs:number|null;
  startedAtMs:number|null;confirmedAtMs:number|null;lastEventAtMs:number;overdue:boolean;defectCount:number};
export const repairEventLabels={opened:'Ремонт зарегистрирован',started:'Работы начаты',reported:'Отчёт передан на проверку',
  returned_for_revision:'Возвращён на доработку',confirmed:'Выполнение подтверждено',cancelled:'Отменён'} as const;
type EventKind=keyof typeof repairEventLabels;
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const uint=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const stamp=(v:unknown):v is number=>uint(v)&&v<=8640000000000000;
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=max;
const own=(o:object,k:unknown)=>typeof k==='string'&&Object.prototype.hasOwnProperty.call(o,k);
const matches=(v:unknown,s:VehicleScope)=>rec(v)&&v.organizationId===s.organizationId&&v.vehicleId===s.vehicleId;
function summary(v:unknown,s:RepairScope):RepairSummary|null{
  if(!rec(v)||v.recordType!=='internal_repair'||v.roadworthinessAssessed!==false||!own(repairLabels,v.state)||
    !uint(v.version)||v.version<1||v.version>1000||!text(v.description,4000)||!stamp(v.lastEventAtMs)||
    (v.plannedEndMs!==null&&!stamp(v.plannedEndMs))||(v.startedAtMs!==null&&!stamp(v.startedAtMs))||
    (v.confirmedAtMs!==null&&!stamp(v.confirmedAtMs))||typeof v.overdue!=='boolean'||!uint(v.defectCount)||v.defectCount>100)return null;
  const state=v.state as State;
  if((state==='confirmed')!==(v.confirmedAtMs!==null)||
    (['planned','cancelled'].includes(state))!==(v.startedAtMs===null)||
    (v.startedAtMs!==null&&v.startedAtMs>v.lastEventAtMs)||
    (v.confirmedAtMs!==null&&(v.startedAtMs===null||v.confirmedAtMs<v.startedAtMs||v.confirmedAtMs>v.lastEventAtMs))||
    (v.overdue&&(v.plannedEndMs===null||state==='confirmed'||state==='cancelled')))return null;
  return {scope:{...s},state,version:v.version,description:v.description,plannedEndMs:v.plannedEndMs,
    startedAtMs:v.startedAtMs,confirmedAtMs:v.confirmedAtMs,lastEventAtMs:v.lastEventAtMs,overdue:v.overdue,defectCount:v.defectCount};
}
export function decodeInternalRepairPage(raw:unknown,s:VehicleScope,after:string|null){
  if(!rec(raw)||!matches(raw.scope,s)||raw.after!==after||!Array.isArray(raw.items)||raw.items.length>20||
    (raw.nextAfter!==null&&!uuid(raw.nextAfter)))return null;
  const items:RepairSummary[]=[];let previous=after;
  for(const x of raw.items){
    if(!rec(x)||!rec(x.scope)||!matches(x.scope,s)||!uuid(x.scope.repairId)||(previous!==null&&x.scope.repairId<=previous))return null;
    const d=summary(x,{...s,repairId:x.scope.repairId});if(!d)return null;items.push(d);previous=d.scope.repairId;
  }
  if(raw.nextAfter!==null&&(items.length!==20||raw.nextAfter!==previous))return null;
  return {items,nextAfter:raw.nextAfter as string|null};
}
export function decodeInternalRepairDetail(raw:unknown,s:RepairScope){
  if(!rec(raw)||!rec(raw.scope)||!matches(raw.scope,s)||raw.scope.repairId!==s.repairId||!rec(raw.repair))return null;
  const r=raw.repair;
  if(!matches(r,s)||r.repairId!==s.repairId||r.platformOrderCreated!==false||r.stockMovementCreated!==false||
    r.financialOperationCreated!==false||!Array.isArray(r.defectIds)||!r.defectIds.every(uuid)||new Set(r.defectIds).size!==r.defectIds.length)return null;
  const base=summary({...r,defectCount:r.defectIds.length},s);
  if(!base||!Array.isArray(raw.events)||raw.events.length!==base.version)return null;
  const events:{kind:EventKind;atMs:number;reason?:string}[]=[],seen=new Set<string>();
  let state:State='planned',previous=-1,startedAtMs:number|null=null,confirmedAtMs:number|null=null;
  for(const [i,e] of raw.events.entries()){
    if(!rec(e)||!uuid(e.id)||!uuid(e.actorId)||seen.has(e.id)||!stamp(e.atMs)||e.atMs<previous||!own(repairEventLabels,e.kind))return null;
    const kind=e.kind as EventKind;
    if(i===0){if(kind!=='opened'||e.description!==base.description||e.plannedEndMs!==base.plannedEndMs||
      !Array.isArray(e.defectIds)||JSON.stringify(e.defectIds)!==JSON.stringify(r.defectIds))return null;}
    else if(kind==='started'&&state==='planned'){state='in_progress';startedAtMs=e.atMs;}
    else if(kind==='reported'&&state==='in_progress'){state='awaiting_confirmation';}
    else if(kind==='returned_for_revision'&&state==='awaiting_confirmation'&&text(e.reason,2000)){state='in_progress';}
    else if(kind==='confirmed'&&state==='awaiting_confirmation'&&text(e.basis,2000)&&uuid(e.evidenceRef)){state='confirmed';confirmedAtMs=e.atMs;}
    else if(kind==='cancelled'&&state==='planned'&&text(e.reason,2000)){state='cancelled';}
    else return null;
    seen.add(e.id);previous=e.atMs;events.push({kind,atMs:e.atMs,...(text(e.reason,2000)?{reason:e.reason}:{})});
  }
  if(previous!==base.lastEventAtMs||state!==base.state||startedAtMs!==base.startedAtMs||confirmedAtMs!==base.confirmedAtMs)return null;
  let report:null|{finishedAtMs:number;workSummary:string;laborMs:number;workerCount:number;materials:{skuId:string;issueId:string;quantity:number}[]}=null;
  if(state==='awaiting_confirmation'||state==='confirmed'){
    const p=r.report;
    if(!rec(p)||!stamp(p.finishedAtMs)||base.startedAtMs===null||p.finishedAtMs<base.startedAtMs||p.finishedAtMs>base.lastEventAtMs||
      !text(p.workSummary,4000)||!uuid(p.evidenceRef)||!Array.isArray(p.labor)||p.labor.length<1||p.labor.length>200||
      !Array.isArray(p.materials)||p.materials.length>200)return null;
    const lines=new Set<string>(),issues=new Set<string>(),workers=new Map<string,{from:number;to:number}[]>(),materials:{skuId:string;issueId:string;quantity:number}[]=[];
    let laborMs=0;
    for(const l of p.labor){
      if(!rec(l)||!uuid(l.lineId)||lines.has(l.lineId)||!uuid(l.workerId)||!text(l.description,2000)||!stamp(l.fromMs)||!stamp(l.toMs)||
        l.fromMs<base.startedAtMs||l.toMs<=l.fromMs||l.toMs>p.finishedAtMs)return null;
      lines.add(l.lineId);laborMs+=l.toMs-l.fromMs;const a=workers.get(l.workerId)??[];a.push({from:l.fromMs,to:l.toMs});workers.set(l.workerId,a);
    }
    for(const a of workers.values()){a.sort((x,y)=>x.from-y.from);if(a.some((x,i)=>i>0&&x.from<a[i-1].to))return null;}
    for(const m of p.materials){
      if(!rec(m)||!uuid(m.lineId)||lines.has(m.lineId)||!uuid(m.skuId)||!uuid(m.issueId)||!uint(m.quantity)||m.quantity<1||m.quantity>1000000)return null;
      const k=m.skuId+':'+m.issueId;if(issues.has(k))return null;issues.add(k);lines.add(m.lineId);
      materials.push({skuId:m.skuId,issueId:m.issueId,quantity:m.quantity});
    }
    if(!uint(laborMs)||laborMs!==r.laborMs)return null;
    report={finishedAtMs:p.finishedAtMs,workSummary:p.workSummary,laborMs,workerCount:workers.size,materials};
  }else if(r.report!==null||r.laborMs!==null)return null;
  return {...base,defectIds:r.defectIds as string[],events,report};
}
export function filterInternalRepairs(items:readonly RepairSummary[],state:State|'all',query:string,overdue:boolean){
  const q=query.trim().toLocaleLowerCase('ru-RU');
  return items.filter(x=>(state==='all'||x.state===state)&&(!overdue||x.overdue)&&(!q||x.description.toLocaleLowerCase('ru-RU').includes(q)));
}
