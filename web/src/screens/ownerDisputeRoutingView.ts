type Action='first'|'handoff'|'none';
type AssignmentMode='none'|'manual'|'automatic'|'automatic_handoff'|'automatic_fallback';
type StaffStatus='candidate'|'at_capacity'|'off_shift'|'ineligible'|'unknown';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const event=/^[1-9][0-9]{0,18}$/;
const generation=/^(0|[1-9][0-9]{0,18})$/;
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const stamp=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=8640000000000000;
const count=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
export type RoutingState={caseId:string;generation:string;latestAssignmentId:string|null;action:Action;
  sourceStatus:'open'|'resolved';assignmentMode:AssignmentMode};
export type RoutingCommand={action:'first';generation:string}|{action:'handoff';generation:string;expectedLastAssignmentId:string};
export type LoadView={coverage:'configured_roster_only'|'partial';asOf:number;rosterVersion:string;recommendedStaffId:string|null;
  items:{staffId:string;status:StaffStatus;openDisputes:number|null;capacity:number|null;shiftEndAt:number|null}[]};
export function decodeRoutingState(x:unknown,caseId:string):RoutingState{
  if(!object(x)||x.caseId!==caseId||!uuid.test(caseId)||typeof x.generation!=='string'||!generation.test(x.generation)||
    (x.latestAssignmentId!==null&&(typeof x.latestAssignmentId!=='string'||!event.test(x.latestAssignmentId)))||
    (x.sourceStatus!=='open'&&x.sourceStatus!=='resolved')||
    !['none','first','handoff'].includes(String(x.action))||
    !['none','manual','automatic','automatic_handoff','automatic_fallback'].includes(String(x.assignmentMode))||
    (x.sourceStatus==='resolved'&&x.action!=='none')||
    (x.assignmentMode==='none')!==(x.latestAssignmentId===null)||
    (x.action==='first'&&(x.latestAssignmentId!==null||x.assignmentMode!=='none'))||
    (x.action==='handoff'&&(x.latestAssignmentId===null||!['automatic','automatic_handoff'].includes(String(x.assignmentMode)))))
    throw Error('Invalid routing state');
  return {caseId,generation:x.generation,latestAssignmentId:x.latestAssignmentId as string|null,
    sourceStatus:x.sourceStatus,action:x.action as Action,assignmentMode:x.assignmentMode as AssignmentMode};
}
export function routingCommand(s:RoutingState):RoutingCommand|null{
  if(s.sourceStatus!=='open')return null;
  if(s.action==='first'&&s.latestAssignmentId===null)return {action:'first',generation:s.generation};
  if(s.action==='handoff'&&s.latestAssignmentId!==null)return {action:'handoff',generation:s.generation,expectedLastAssignmentId:s.latestAssignmentId};
  return null;
}
export function decodeRoutingLoad(x:unknown):LoadView{
  if(!object(x)||(x.coverage!=='configured_roster_only'&&x.coverage!=='partial')||!stamp(x.asOf)||
    typeof x.rosterVersion!=='string'||!/^[a-zA-Z0-9_-]{1,60}$/.test(x.rosterVersion)||
    !Array.isArray(x.items)||x.items.length>100||
    (x.recommendedStaffId!==null&&(typeof x.recommendedStaffId!=='string'||!uuid.test(x.recommendedStaffId))))throw Error('Invalid shift load');
  const seen=new Set<string>();
  const items=x.items.map((r:unknown)=>{
    if(!object(r)||typeof r.staffId!=='string'||!uuid.test(r.staffId)||seen.has(r.staffId)||
      !['candidate','at_capacity','off_shift','ineligible','unknown'].includes(String(r.status))||
      (r.openDisputes!==null&&!count(r.openDisputes))||
      (r.capacity!==null&&(!count(r.capacity)||r.capacity<1||r.capacity>1000))||
      (r.shiftEndAt!==null&&!stamp(r.shiftEndAt)))throw Error('Invalid staff load');
    if(r.status==='candidate'||r.status==='at_capacity'){
      if(!count(r.openDisputes)||!count(r.capacity)||!stamp(r.shiftEndAt)||r.shiftEndAt<=(x.asOf as number)||
        (r.status==='candidate')!==(r.openDisputes<r.capacity))throw Error('Invalid capacity evidence');
    }
    seen.add(r.staffId);
    return {staffId:r.staffId,status:r.status as StaffStatus,openDisputes:r.openDisputes as number|null,
      capacity:r.capacity as number|null,shiftEndAt:r.shiftEndAt as number|null};
  });
  if(x.recommendedStaffId!==null&&!items.some(r=>r.staffId===x.recommendedStaffId&&r.status==='candidate'))
    throw Error('Invalid recommended staff');
  return {coverage:x.coverage,asOf:x.asOf,rosterVersion:x.rosterVersion,recommendedStaffId:x.recommendedStaffId as string|null,items};
}
const messages:Record<string,string>={assigned:'Назначение записано.',transferred:'Задача передана в другую смену.',
  admin_queue:'Задача остаётся или возвращена в очередь руководителя.',already_routed:'Назначение уже существует.',
  assignment_changed:'Назначение изменилось. Обновите данные.',source_resolved:'Спор завершён.',
  manual_or_fallback:'Ручное назначение или возврат в общую очередь сохранены.',keep_current:'Текущий ответственный сохраняется.',
  load_unavailable:'Недостаточно данных о смене или нагрузке. Назначение не изменено.',disabled:'Операция отключена.'};
export function decodeRoutingResult(x:unknown):string{
  if(!object(x)||typeof x.status!=='string'||!Object.prototype.hasOwnProperty.call(messages,x.status))throw Error('Invalid routing response');
  return messages[x.status];
}
