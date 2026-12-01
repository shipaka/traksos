import {decodeOwnerOverview} from './fleetOwnerOverviewView.ts';
import {decodeComponentPlanning} from './componentPlanningView.ts';
import {statuses,priorities,type Status,type Priority} from './fleetDefectView.ts';
export type TechnicalRequest={organizationId:string;audience:'mechanic'|'owner';period:{fromMs:number;toMs:number}|null};
export type QueueItem={vehicleId:string;vehicleLabel:string;defectId:string;description:string;
  priority:Priority;status:Exclude<Status,'resolved'>;dueMs:number|null;overdue:boolean;assigned:boolean};
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uint=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
const stamp=(n:unknown):n is number=>uint(n)&&n<=8640000000000000;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=max;
const own=(o:object,k:unknown)=>typeof k==='string'&&Object.prototype.hasOwnProperty.call(o,k);
function counts<K extends string>(raw:unknown,keys:readonly K[]):({complete:boolean}&Record<K,number>)|null{
  if(!rec(raw)||typeof raw.complete!=='boolean'||keys.some(k=>!uint(raw[k])))return null;
  return {complete:raw.complete,...Object.fromEntries(keys.map(k=>[k,raw[k]]))} as {complete:boolean}&Record<K,number>;
}
const defectKeys=['observedUnresolved','observedCritical','observedOverdue','observedUnassigned','observedInRepair','observedAwaitingConfirmation','observedAffectedVehicles'] as const;
const purchaseKeys=['observedAwaitingApproval','observedAwaitingDelivery','observedClosedShort'] as const;
const stockKeys=['observedSkuCount','observedShortageSkuCount','observedUnknownSkuCount'] as const;
function readiness(raw:unknown,req:TechnicalRequest,asOfMs:number){
  if(!rec(raw)||!req.period||!rec(raw.period)||raw.period.fromMs!==req.period.fromMs||raw.period.toMs!==req.period.toMs||
    !stamp(raw.period.fromMs)||!stamp(raw.period.toMs)||raw.period.toMs<=raw.period.fromMs||raw.period.toMs>asOfMs||
    !uint(raw.vehicleCount)||!uint(raw.exposureMs)||!uint(raw.readyMs)||!uint(raw.downMs)||!uint(raw.unknownMs)||!uint(raw.conflictMs))return null;
  const known=raw.readyMs+raw.downMs,total=known+raw.unknownMs;
  const ratio=(n:number,d:number)=>d===0?null:Math.round(n/d*10000)/100;
  if(!uint(total)||total!==raw.exposureMs||raw.conflictMs>raw.unknownMs||
    raw.readinessPct!==ratio(raw.readyMs,known)||raw.coveragePct!==ratio(known,total))return null;
  return {period:{...req.period},vehicleCount:raw.vehicleCount,exposureMs:total,readyMs:raw.readyMs,downMs:raw.downMs,
    unknownMs:raw.unknownMs,conflictMs:raw.conflictMs,readinessPct:ratio(raw.readyMs,known),coveragePct:ratio(known,total)};
}
export function decodeTechnicalWorkspace(raw:unknown,req:TechnicalRequest){
  if(!rec(raw)||raw.organizationId!==req.organizationId||raw.audience!==req.audience||!stamp(raw.asOfMs)||
    raw.roadworthinessAssessed!==false||raw.purchaseCreated!==false)return null;
  if(req.audience==='mechanic'&&(raw.purchases!==null||raw.stock!==null||raw.readiness!==null))return null;
  const vehicles=counts(raw.vehicles,['observedCount'] as const);
  const dc=counts(raw.defects,defectKeys),purchases=counts(raw.purchases,purchaseKeys),stock=counts(raw.stock,stockKeys);
  const ready=readiness(raw.readiness,req,raw.asOfMs);
  if((raw.vehicles!==null&&!vehicles)||(raw.defects!==null&&!dc)||(raw.purchases!==null&&!purchases)||
    (raw.stock!==null&&!stock)||(raw.readiness!==null&&!ready))return null;
  let defects:null|(NonNullable<typeof dc>&{queue:QueueItem[];more:boolean})=null;
  if(dc){
    if(!vehicles||!rec(raw.defects)||!Array.isArray(raw.defects.queue)||typeof raw.defects.more!=='boolean'||
      raw.defects.queue.length!==Math.min(dc.observedUnresolved,30)||raw.defects.more!==(dc.observedUnresolved>30)||
      (dc.complete&&!vehicles.complete)||dc.observedAffectedVehicles>vehicles.observedCount||
      defectKeys.some(k=>dc[k]>dc.observedUnresolved))return null;
    const queue:QueueItem[]=[],seen=new Set<string>(),labels=new Map<string,string>();
    for(const d of raw.defects.queue){
      if(!rec(d)||!uuid(d.vehicleId)||!uuid(d.defectId)||!text(d.vehicleLabel,200)||!text(d.description,2000)||
        !own(priorities,d.priority)||!own(statuses,d.status)||d.status==='resolved'||
        (d.dueMs!==null&&!stamp(d.dueMs))||typeof d.overdue!=='boolean'||typeof d.assigned!=='boolean'||
        d.overdue!==(d.dueMs!==null&&raw.asOfMs>(d.dueMs as number)))return null;
      const key=d.vehicleId+':'+d.defectId;
      if(seen.has(key)||(labels.has(d.vehicleId)&&labels.get(d.vehicleId)!==d.vehicleLabel))return null;
      seen.add(key);labels.set(d.vehicleId,d.vehicleLabel);
      queue.push({vehicleId:d.vehicleId,defectId:d.defectId,vehicleLabel:d.vehicleLabel,description:d.description,
        priority:d.priority as Priority,status:d.status as QueueItem['status'],dueMs:d.dueMs as number|null,overdue:d.overdue,assigned:d.assigned});
    }
    if(labels.size>dc.observedAffectedVehicles||queue.filter(d=>d.priority==='critical').length>dc.observedCritical||
      queue.filter(d=>d.overdue).length>dc.observedOverdue||queue.filter(d=>!d.assigned).length>dc.observedUnassigned)return null;
    defects={...dc,queue,more:raw.defects.more};
  }
  if(stock&&(stock.observedShortageSkuCount+stock.observedUnknownSkuCount>stock.observedSkuCount||
    (stock.complete&&stock.observedUnknownSkuCount!==0)))return null;
  const planning=raw.planning===undefined||raw.planning===null?null:decodeComponentPlanning(raw.planning,req,raw.asOfMs);
  if(raw.planning!==undefined&&raw.planning!==null&&!planning)return null;
  if(req.audience!=='owner'&&raw.ownerOverview!==undefined)return null;
  const ownerOverview=raw.ownerOverview===undefined||raw.ownerOverview===null?null:decodeOwnerOverview(raw.ownerOverview,req,raw.asOfMs,vehicles?.observedCount??null);
  if(raw.ownerOverview!==undefined&&raw.ownerOverview!==null&&!ownerOverview)return null;
  if(ownerOverview?.downtime&&(!ready||ownerOverview.downtime.confirmedDownMs!==ready.downMs))return null;
  return {organizationId:req.organizationId,audience:req.audience,asOfMs:raw.asOfMs,vehicles,defects,purchases,stock,readiness:ready,planning,planningEnabled:raw.planning!==undefined,ownerOverview};
}
export function filterTechnicalQueue(items:readonly QueueItem[],f:{query:string;priority:Priority|'all';status:QueueItem['status']|'all';overdue:boolean;unassigned:boolean}){
  const q=f.query.trim().toLocaleLowerCase('ru-RU');
  return items.filter(d=>(f.priority==='all'||d.priority===f.priority)&&(f.status==='all'||d.status===f.status)&&
    (!f.overdue||d.overdue)&&(!f.unassigned||!d.assigned)&&(!q||(d.description+' '+d.vehicleLabel).toLocaleLowerCase('ru-RU').includes(q)));
}
