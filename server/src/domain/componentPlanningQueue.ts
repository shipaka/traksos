import {componentTaskKey,type projectComponentServiceTask} from './componentServiceTask.ts';
type Task=ReturnType<typeof projectComponentServiceTask>;
export type PlanningVehicle={vehicleId:string;label:string};
export type PlanningTask={task:Task;componentLabel:string};
export interface PlanningInput{
  organizationId:string;audience:'owner'|'mechanic';actorId:string;membershipId:string;
  asOfMs:number;vehicles:readonly PlanningVehicle[];items:readonly PlanningTask[];complete:boolean;
}
const ms=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const text=(v:unknown):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=200;
const fail=():never=>{throw new Error('invalid_component_planning_snapshot');};
export function buildComponentPlanningQueue(s:PlanningInput){
  if(!uuid(s.organizationId)||!uuid(s.actorId)||!uuid(s.membershipId)||!ms(s.asOfMs)||
    !['owner','mechanic'].includes(s.audience)||typeof s.complete!=='boolean'||s.vehicles.length>5000||s.items.length>20000)fail();
  const labels=new Map<string,string>();
  for(const v of s.vehicles){if(!uuid(v.vehicleId)||!text(v.label)||labels.has(v.vehicleId))fail();labels.set(v.vehicleId,v.label);}
  const seen=new Set<string>();
  const queue=s.items.flatMap(({task:t,componentLabel})=>{
    const key=componentTaskKey(t);
    if(t.organizationId!==s.organizationId||!labels.has(t.vehicleId)||seen.has(key)||!text(componentLabel)||
      !['planned','assigned','accepted','completed','cancelled'].includes(t.state)||
      !ms(t.lastAtMs)||t.lastAtMs>s.asOfMs||!Number.isSafeInteger(t.version)||t.version<1||t.version>1000||
      (t.plannedAtMs!==null&&!ms(t.plannedAtMs))||t.policyReset!==false||t.repairCreated!==false||t.financialOperationCreated!==false)fail();
    seen.add(key);
    if(t.state==='completed'||t.state==='cancelled')return [];
    if(t.state==='planned'?t.assignee!==null:(!t.assignee||!uuid(t.assignee.membershipId)||!uuid(t.assignee.userId)))fail();
    if(s.audience==='mechanic'&&(t.assignee?.userId!==s.actorId||t.assignee?.membershipId!==s.membershipId))return [];
    const overdue=t.plannedAtMs!==null&&t.plannedAtMs<s.asOfMs;
    if(t.overdue!==overdue)fail();
    return [{key,vehicleId:t.vehicleId,vehicleLabel:labels.get(t.vehicleId)!,componentId:t.componentId,
      installationEventId:t.installationEventId,policyRevisionId:t.policyRevisionId,componentLabel,
      state:t.state as 'planned'|'assigned'|'accepted',plannedAtMs:t.plannedAtMs,overdue,
      version:t.version,assigned:t.assignee!==null}];
  }).sort((a,b)=>Number(b.overdue)-Number(a.overdue)||(a.plannedAtMs??Number.MAX_SAFE_INTEGER)-(b.plannedAtMs??Number.MAX_SAFE_INTEGER)||a.key.localeCompare(b.key));
  return {organizationId:s.organizationId,audience:s.audience,asOfMs:s.asOfMs,complete:s.complete,
    observedOpen:queue.length,observedOverdue:queue.filter(t=>t.overdue).length,
    observedUnassigned:queue.filter(t=>!t.assigned).length,observedAccepted:queue.filter(t=>t.state==='accepted').length,
    queue:queue.slice(0,50),more:queue.length>50};
}
