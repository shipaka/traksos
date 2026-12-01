import type {TechnicalRequest} from './fleetTechnicalWorkspaceView.ts';
type Row={key:string;vehicleId:string;vehicleLabel:string;componentId:string;installationEventId:string;policyRevisionId:string;
  componentLabel:string;state:'planned'|'assigned'|'accepted';plannedAtMs:number|null;overdue:boolean;version:number;assigned:boolean};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const uint=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const ms=(v:unknown):v is number=>uint(v)&&v<=8640000000000000;
const text=(v:unknown):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=200;
export function decodeComponentPlanning(raw:unknown,req:TechnicalRequest,asOfMs:number){
  if(!obj(raw)||raw.organizationId!==req.organizationId||raw.audience!==req.audience||raw.asOfMs!==asOfMs||!ms(asOfMs)||
    typeof raw.complete!=='boolean'||!uint(raw.observedOpen)||raw.observedOpen>20000||
    !uint(raw.observedOverdue)||!uint(raw.observedUnassigned)||!uint(raw.observedAccepted)||
    [raw.observedOverdue,raw.observedUnassigned,raw.observedAccepted].some(n=>n>Number(raw.observedOpen))||
    Number(raw.observedUnassigned)+Number(raw.observedAccepted)>raw.observedOpen||
    (req.audience==='mechanic'&&raw.observedUnassigned!==0)||
    !Array.isArray(raw.queue)||raw.queue.length!==Math.min(raw.observedOpen,50)||raw.more!==(raw.observedOpen>50))return null;
  const queue:Row[]=[],seen=new Set<string>();
  for(const v of raw.queue){
    if(!obj(v)||!uuid(v.vehicleId)||!uuid(v.componentId)||!uuid(v.installationEventId)||!uuid(v.policyRevisionId)||
      !text(v.vehicleLabel)||!text(v.componentLabel)||(v.state!=='planned'&&v.state!=='assigned'&&v.state!=='accepted')||
      (v.plannedAtMs!==null&&!ms(v.plannedAtMs))||!uint(v.version)||v.version<1||v.version>1000||
      v.assigned!==(v.state!=='planned')||v.overdue!==(v.plannedAtMs!==null&&asOfMs>v.plannedAtMs)||
      (req.audience==='mechanic'&&v.state==='planned'))return null;
    const key=JSON.stringify([req.organizationId,v.vehicleId,v.componentId,v.installationEventId,v.policyRevisionId]);
    if(v.key!==key||seen.has(key))return null;
    seen.add(key);queue.push({key,vehicleId:v.vehicleId,vehicleLabel:v.vehicleLabel,componentId:v.componentId,
      installationEventId:v.installationEventId,policyRevisionId:v.policyRevisionId,componentLabel:v.componentLabel,
      state:v.state,plannedAtMs:v.plannedAtMs,overdue:v.overdue as boolean,version:v.version,assigned:v.assigned as boolean});
  }
  if(queue.filter(x=>x.overdue).length>raw.observedOverdue||queue.filter(x=>!x.assigned).length>raw.observedUnassigned||
    queue.filter(x=>x.state==='accepted').length>raw.observedAccepted)return null;
  return {complete:raw.complete,observedOpen:raw.observedOpen,observedOverdue:raw.observedOverdue,
    observedUnassigned:raw.observedUnassigned,observedAccepted:raw.observedAccepted,queue,more:raw.more as boolean};
}
