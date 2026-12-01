import {parseMoscowDeadline} from './fleetDefectCommands.ts';
import {decodeInternalRepairDetail,type RepairScope,type RepairSummary} from './fleetInternalRepairView.ts';
export type Kind='opened'|'started'|'reported'|'returned_for_revision'|'confirmed'|'cancelled';
export type Choice={id:string;label:string};
export type IssueChoice={skuId:string;issueId:string;quantity:number;label:string};
export type Choices={defects:readonly Choice[];workers:readonly Choice[];issues:readonly IssueChoice[];
  reports:readonly Choice[];confirmations:readonly Choice[]};
export type LaborDraft={lineId:string;workerId:string;from:string;to:string;description:string};
export type MaterialDraft={lineId:string;skuId:string;issueId:string};
export type Draft={kind:Kind;note:string;due:string;defectIds:string[];finished:string;evidenceRef:string;
  labor:LaborDraft[];materials:MaterialDraft[]};
export type Command={eventId:string;expectedVersion:number;action:Record<string,unknown>&{kind:Kind}};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const note=(v:string,max:number)=>!!v.trim()&&v.trim().length<=max;
const uint=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const unique=(v:readonly string[])=>new Set(v).size===v.length;
const selected=(a:readonly Choice[],id:string)=>uuid(id)&&a.some(x=>x.id===id);
export const actionLabels:Record<Kind,string>={opened:'Зарегистрировать ремонт',started:'Начать работы',reported:'Передать отчёт на проверку',
  returned_for_revision:'Вернуть на доработку',confirmed:'Подтвердить выполнение',cancelled:'Отменить до начала работ'};
export function repairActions(d:RepairSummary|null,allowed:readonly Kind[]):Kind[]{
  const options:Kind[]=!d?['opened']:d.state==='planned'?['started','cancelled']:d.state==='in_progress'?['reported']:
    d.state==='awaiting_confirmation'?['confirmed','returned_for_revision']:[];
  return options.filter(k=>allowed.includes(k));
}
export function buildRepairCommand(d:RepairSummary|null,allowed:readonly Kind[],f:Draft,c:Choices,eventId:string,now:number):Command|null{
  if(!uuid(eventId)||!uint(now)||!repairActions(d,allowed).includes(f.kind))return null;
  let action:Command['action'];
  const n=f.note.trim();
  switch(f.kind){
    case 'opened':{
      const due=f.due?parseMoscowDeadline(f.due):null;
      if(!note(n,4000)||(f.due!==''&&(due===null||due<now))||f.defectIds.length>100||!unique(f.defectIds)||
        f.defectIds.some(id=>!selected(c.defects,id)))return null;
      action={kind:f.kind,description:n,defectIds:[...f.defectIds],plannedEndMs:due};break;
    }
    case 'started':action={kind:f.kind};break;
    case 'cancelled':case 'returned_for_revision':
      if(!note(n,2000))return null;action={kind:f.kind,reason:n};break;
    case 'confirmed':
      if(!note(n,2000)||!selected(c.confirmations,f.evidenceRef))return null;
      action={kind:f.kind,basis:n,evidenceRef:f.evidenceRef};break;
    case 'reported':{
      const start=d?.startedAtMs,finish=parseMoscowDeadline(f.finished);
      if(start===undefined||start===null||finish===null||finish<start||finish>now||!note(n,4000)||
        !selected(c.reports,f.evidenceRef)||!f.labor.length||f.labor.length>200||f.materials.length>200||
        !unique([...f.labor.map(x=>x.lineId),...f.materials.map(x=>x.lineId)])||
        !unique(f.materials.map(x=>x.skuId+':'+x.issueId)))return null;
      const labor:{lineId:string;workerId:string;fromMs:number;toMs:number;description:string}[]=[];
      const groups=new Map<string,typeof labor>();
      for(const l of f.labor){
        const fromMs=parseMoscowDeadline(l.from),toMs=parseMoscowDeadline(l.to);
        if(!uuid(l.lineId)||!selected(c.workers,l.workerId)||!note(l.description,2000)||fromMs===null||toMs===null||
          fromMs<start||toMs<=fromMs||toMs>finish)return null;
        const row={lineId:l.lineId,workerId:l.workerId,fromMs,toMs,description:l.description.trim()};
        labor.push(row);const a=groups.get(l.workerId)??[];a.push(row);groups.set(l.workerId,a);
      }
      for(const a of groups.values()){a.sort((x,y)=>x.fromMs-y.fromMs);if(a.some((x,i)=>i>0&&x.fromMs<a[i-1].toMs))return null;}
      const materials:{lineId:string;skuId:string;issueId:string;quantity:number}[]=[];
      for(const m of f.materials){
        const x=c.issues.find(i=>i.skuId===m.skuId&&i.issueId===m.issueId);
        if(!x||!uuid(m.lineId)||!uuid(m.skuId)||!uuid(m.issueId)||!uint(x.quantity)||x.quantity<1||x.quantity>1000000)return null;
        materials.push({...m,quantity:x.quantity});
      }
      action={kind:f.kind,report:{finishedAtMs:finish,workSummary:n,labor,materials,evidenceRef:f.evidenceRef}};break;
    }
    default:return null;
  }
  return {eventId,expectedVersion:d?.version??0,action};
}
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function canonical(v:unknown):unknown{
  if(Array.isArray(v))return v.map(canonical);
  if(rec(v))return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));
  return v;
}
export function verifyRepairAck(raw:unknown,s:RepairScope,c:Command){
  const d=decodeInternalRepairDetail(raw,s);
  if(!d||!rec(raw)||raw.eventId!==c.eventId||!Array.isArray(raw.events)||d.version<c.expectedVersion+1)return null;
  const e=raw.events[c.expectedVersion];
  if(!rec(e)||e.id!==c.eventId)return null;
  const {id:_id,actorId:_actor,atMs:_at,...payload}=e;
  return JSON.stringify(canonical(payload))===JSON.stringify(canonical(c.action))?d:null;
}
