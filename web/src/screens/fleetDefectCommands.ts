import type {DefectSummary,VehicleScope} from './fleetDefectView.ts';

export type ActionKind='reported'|'triaged'|'assigned'|'deferred'|'repair_started'|'repair_reported'|'confirmed'|'reopened';
export type Choice={id:string;label:string};
export type ActionDraft={kind:ActionKind;note:string;priority:string;ref:string;due:string};
export type CommandScope=VehicleScope&{defectId:string};
export type Command={eventId:string;expectedVersion:number;action:Record<string,unknown>&{kind:ActionKind}};
export type Choices={assignees:readonly Choice[];repairs:readonly Choice[];repairEvidence:readonly Choice[];verificationEvidence:readonly Choice[]};
export const actionLabels:Record<ActionKind,string>={
  reported:'Зарегистрировать неисправность',triaged:'Определить срочность',assigned:'Назначить ответственного',
  deferred:'Отложить ремонт',repair_started:'Начать ремонт',repair_reported:'Передать на проверку',
  confirmed:'Подтвердить устранение',reopened:'Открыть повторно',
};
const uuid=(v:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
export function possibleActions(d:DefectSummary|null,allowed:readonly ActionKind[]):ActionKind[]{
  let candidates:ActionKind[];
  if(!d)candidates=['reported'];
  else if(d.status==='resolved')candidates=['reopened'];
  else {
    candidates=['triaged','assigned'];
    if(d.status==='open'||d.status==='deferred'){
      if(d.responsibleId&&d.priority!=='critical'&&d.priority!=='unclassified')candidates.push('deferred');
      if(d.responsibleId)candidates.push('repair_started');
    }else if(d.status==='in_repair')candidates.push('repair_reported');
    else if(d.status==='awaiting_confirmation')candidates.push('confirmed','reopened');
  }
  return candidates.filter(v=>allowed.includes(v));
}
// Input is explicitly Moscow civil time. Strict round-trip rejects impossible dates.
export function parseMoscowDeadline(value:string):number|null{
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return null;
  const t=Date.parse(value+':00+03:00');
  return Number.isSafeInteger(t)&&t>=0&&new Date(t+10800000).toISOString().slice(0,16)===value?t:null;
}
export function buildDefectCommand(d:DefectSummary|null,allowed:readonly ActionKind[],draft:ActionDraft,choices:Choices,eventId:string,now:number):Command|null{
  if(!uuid(eventId)||!possibleActions(d,allowed).includes(draft.kind))return null;
  const note=draft.note.trim(),noteOk=note.length>0&&note.length<=2000;
  const selected=(list:readonly Choice[])=>uuid(draft.ref)&&list.some(v=>v.id===draft.ref);
  const due=draft.due?parseMoscowDeadline(draft.due):null;
  const hasDue=due!==null&&due>=now;
  let action:Command['action'];
  switch(draft.kind){
    case 'reported':if(!noteOk)return null;action={kind:'reported',description:note};break;
    case 'triaged':if(!noteOk||!['routine','urgent','critical'].includes(draft.priority))return null;
      action={kind:'triaged',priority:draft.priority,reason:note};break;
    case 'assigned':
      if(!selected(choices.assignees)||(draft.due!==''&&!hasDue))return null;
      if(d?.status==='deferred'&&due!==d.dueMs)return null;
      action={kind:'assigned',responsibleId:draft.ref,dueMs:due};break;
    case 'deferred':if(!noteOk||due===null||due<=now)return null;action={kind:'deferred',dueMs:due,reason:note};break;
    case 'repair_started':if(!selected(choices.repairs))return null;action={kind:'repair_started',repairRef:draft.ref};break;
    case 'repair_reported':if(!selected(choices.repairEvidence))return null;action={kind:'repair_reported',evidenceRef:draft.ref};break;
    case 'confirmed':if(!noteOk||!selected(choices.verificationEvidence))return null;
      action={kind:'confirmed',evidenceRef:draft.ref,reason:note};break;
    case 'reopened':if(!noteOk)return null;action={kind:'reopened',reason:note};break;
    default:return null;
  }
  return {eventId,expectedVersion:d?.version??0,action};
}
