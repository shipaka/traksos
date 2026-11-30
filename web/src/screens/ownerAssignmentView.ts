const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const gen=(x:unknown):x is string=>typeof x==='string'&&/^(0|[1-9][0-9]{0,18})$/.test(x);
const event=(x:unknown):x is string=>gen(x)&&x!=='0';
const instant=(x:unknown):x is string=>typeof x==='string'&&x.length<=40&&Number.isFinite(Date.parse(x));
const stamp=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=8640000000000000;
const maybeUuid=(x:unknown):x is string|null=>x===null||uuid(x);
const fail=():never=>{throw Error('Некорректные данные назначения');};
export type AssignmentInput={requestId:string;generation:string;expectedLastAssignmentId:string|null;assigneeId:string|null};
export type AssignmentEvent={id:string;actorId:string|null;createdAt:string;requestId:string;generation:string;assigneeId:string|null};
export type Assignment={caseId:string;status:'open'|'resolved';generation:string;latestAssignmentId:string|null;recordedAssigneeId:string|null;effectiveAssigneeId:string|null;routing:'source_resolved'|'assigned'|'admin_queue';history:AssignmentEvent[];historyTruncated:boolean};
export type StaffOption={id:string;name:string|null;roles:('admin'|'moderator')[]};
export type StaffPicker={items:StaffOption[];truncated:boolean};
function row(x:unknown):AssignmentEvent{
  if(!obj(x)||!event(x.id)||!maybeUuid(x.actorId)||!instant(x.createdAt)||!uuid(x.requestId)||!gen(x.generation)||!maybeUuid(x.assigneeId))return fail();
  return {id:x.id,actorId:x.actorId,createdAt:x.createdAt,requestId:x.requestId,generation:x.generation,assigneeId:x.assigneeId};
}
export function decodeAssignment(x:unknown,caseId:string):Assignment{
  if(!uuid(caseId)||!obj(x)||x.caseId!==caseId||(x.status!=='open'&&x.status!=='resolved')||
    !gen(x.generation)||(x.latestAssignmentId!==null&&!event(x.latestAssignmentId))||
    !maybeUuid(x.recordedAssigneeId)||!maybeUuid(x.effectiveAssigneeId)||
    typeof x.historyTruncated!=='boolean'||!Array.isArray(x.history)||x.history.length>100)return fail();
  const routing=x.status==='resolved'?'source_resolved':x.effectiveAssigneeId?'assigned':'admin_queue';
  if(x.routing!==routing||(x.effectiveAssigneeId!==null&&(x.status!=='open'||x.recordedAssigneeId!==x.effectiveAssigneeId))||
    (x.latestAssignmentId===null&&x.recordedAssigneeId!==null))return fail();
  const history=x.history.map(row);
  if(history.some((r,i)=>i>0&&BigInt(history[i-1].id)<=BigInt(r.id))||new Set(history.map(r=>r.requestId)).size!==history.length)return fail();
  const last=history.find(r=>r.generation===x.generation);
  if((last?.id??null)!==x.latestAssignmentId||(last?.assigneeId??null)!==x.recordedAssigneeId)return fail();
  return {caseId,status:x.status,generation:x.generation,latestAssignmentId:x.latestAssignmentId as string|null,
    recordedAssigneeId:x.recordedAssigneeId,effectiveAssigneeId:x.effectiveAssigneeId,routing,history,historyTruncated:x.historyTruncated};
}
export function decodeStaffPicker(x:unknown):StaffPicker{
  if(!obj(x)||!Array.isArray(x.items)||x.items.length>100||typeof x.truncated!=='boolean')return fail();
  const seen=new Set<string>(),items:StaffOption[]=[];
  for(const r of x.items){
    if(!obj(r)||!uuid(r.id)||seen.has(r.id)||(r.name!==null&&(typeof r.name!=='string'||r.name.length>1000))||
      !Array.isArray(r.roles)||r.roles.length<1||r.roles.length>2||r.roles.some(k=>k!=='admin'&&k!=='moderator')||
      new Set(r.roles).size!==r.roles.length)return fail();
    seen.add(r.id);items.push({id:r.id,name:r.name as string|null,roles:r.roles as StaffOption['roles']});
  }
  return {items,truncated:x.truncated};
}
export function matchesAssignment(r:AssignmentEvent,p:AssignmentInput,actorId:string){
  return r.requestId===p.requestId&&r.actorId===actorId&&r.generation===p.generation&&r.assigneeId===p.assigneeId;
}
export function decodeAssignmentReceipt(x:unknown,caseId:string,p:AssignmentInput,actorId:string){
  if(!obj(x)||x.caseId!==caseId||typeof x.replayed!=='boolean')return fail();
  const r=row(x.assignment);
  if(!matchesAssignment(r,p,actorId))return fail();
  return r;
}
export const slaLabels={reminder:'Приближается срок',overdue:'Просрочено',escalation:'Требуется вмешательство владельца',unassigned:'Нет ответственного'} as const;
type Signal=keyof typeof slaLabels;
type SlaItem={caseId:string;generation:string;priority:number;openedAt:number;dueAt:number;escalateAt:number;effectiveAssigneeId:string|null;overdue:boolean;signals:Signal[]};
export type SlaView={coverage:'unavailable'|'partial'|'registered_disputes_only';asOf:number|null;items:SlaItem[];truncated:boolean;invalidRows:number};
export function decodeSla(x:unknown):SlaView{
  if(!obj(x)||!Array.isArray(x.items)||x.items.length>200||typeof x.truncated!=='boolean'||
    typeof x.invalidRows!=='number'||!Number.isInteger(x.invalidRows)||x.invalidRows<0||x.invalidRows>200)return fail();
  if(x.coverage==='unavailable'){
    if(x.asOf!==null||x.policyVersion!==null||x.items.length||x.truncated||x.invalidRows)return fail();
    return {coverage:'unavailable',asOf:null,items:[],truncated:false,invalidRows:0};
  }
  if((x.coverage!=='partial'&&x.coverage!=='registered_disputes_only')||!stamp(x.asOf)||
    typeof x.policyVersion!=='string'||!/^[a-zA-Z0-9_-]{1,60}$/.test(x.policyVersion)||
    (x.coverage==='partial')!==(x.truncated||x.invalidRows>0))return fail();
  const seen=new Set<string>(),items:SlaItem[]=[];
  for(const r of x.items){
    if(!obj(r)||!uuid(r.caseId)||seen.has(r.caseId)||!gen(r.generation)||typeof r.priority!=='number'||![1,2,3].includes(r.priority)||
      !stamp(r.openedAt)||!stamp(r.dueAt)||!stamp(r.escalateAt)||r.openedAt>x.asOf||r.dueAt<=r.openedAt||r.escalateAt<r.dueAt||
      !maybeUuid(r.effectiveAssigneeId)||r.overdue!==(x.asOf>=r.dueAt)||r.policyVersion!==x.policyVersion||
      !Array.isArray(r.signals)||r.signals.length>2)return fail();
    const signals:Signal[]=[];
    for(const s of r.signals){
      if(!obj(s)||typeof s.kind!=='string'||!Object.hasOwn(slaLabels,s.kind)||typeof s.key!=='string'||!/^[0-9a-f]{64}$/.test(s.key))return fail();
      signals.push(s.kind as Signal);
    }
    const expected=x.asOf>=r.escalateAt?'escalation':x.asOf>=r.dueAt?'overdue':null;
    const timeSignal=signals.filter(s=>s!=='unassigned');
    if(new Set(signals).size!==signals.length||timeSignal.length>1||
      (expected!==null?timeSignal[0]!==expected:timeSignal.some(s=>s!=='reminder'))||
      (signals.includes('unassigned')&&r.effectiveAssigneeId!==null))return fail();
    seen.add(r.caseId);items.push({caseId:r.caseId,generation:r.generation,priority:r.priority,openedAt:r.openedAt,dueAt:r.dueAt,
      escalateAt:r.escalateAt,effectiveAssigneeId:r.effectiveAssigneeId,overdue:r.overdue as boolean,signals});
  }
  return {coverage:x.coverage,asOf:x.asOf,items,truncated:x.truncated,invalidRows:x.invalidRows};
}
