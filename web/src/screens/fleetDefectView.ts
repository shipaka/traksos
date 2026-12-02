// Strictly decode the staged read-only contract. Reject mismatched scope.
export const statuses={open:'Открыта',deferred:'Отложена',in_repair:'В ремонте',awaiting_confirmation:'Ожидает проверки',resolved:'Устранена'} as const;
export const priorities={unclassified:'Не классифицирована',routine:'Плановая',urgent:'Срочная',critical:'Критическая'} as const;
export type Status=keyof typeof statuses;
export type Priority=keyof typeof priorities;
export type VehicleScope={organizationId:string;vehicleId:string};
export type DefectSummary={defectId:string;description:string;status:Status;priority:Priority;
  responsibleId:string|null;dueMs:number|null;overdue:boolean;lastEventAtMs:number;version:number};
export type DefectPage={items:DefectSummary[];nextAfter:string|null};
export type DefectHistoryItem={kind:string;atMs:number;reason?:string;description?:string};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const note=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=2000;
function summary(v:unknown,s:VehicleScope,version:unknown):DefectSummary|null{
  if(!record(v)||v.ownerId!==s.organizationId||v.vehicleId!==s.vehicleId||!uuid(v.defectId)||
    !note(v.description)||typeof v.status!=='string'||!Object.hasOwn(statuses,v.status)||
    typeof v.priority!=='string'||!Object.hasOwn(priorities,v.priority)||
    (v.responsibleId!==null&&!uuid(v.responsibleId))||(v.dueMs!==null&&!stamp(v.dueMs))||
    typeof v.overdue!=='boolean'||!stamp(v.lastEventAtMs)||typeof version!=='number'||
    !Number.isInteger(version)||version<1||version>1000||v.roadworthiness!=='not_assessed'||
    (v.status==='resolved'&&v.overdue))return null;
  return {defectId:v.defectId,description:v.description,status:v.status as Status,priority:v.priority as Priority,
    responsibleId:v.responsibleId,dueMs:v.dueMs,overdue:v.overdue,lastEventAtMs:v.lastEventAtMs,version};
}
const matches=(v:unknown,s:VehicleScope)=>record(v)&&v.organizationId===s.organizationId&&v.vehicleId===s.vehicleId;
export function decodeDefectPage(raw:unknown,s:VehicleScope,after:string|null):DefectPage|null{
  if(!record(raw)||!matches(raw.scope,s)||raw.after!==after||!Array.isArray(raw.items)||raw.items.length>20||
    (raw.nextAfter!==null&&!uuid(raw.nextAfter)))return null;
  const items:DefectSummary[]=[];let previous=after;
  for(const item of raw.items){
    const decoded=record(item)?summary(item,s,item.version):null;
    if(!decoded||(previous!==null&&decoded.defectId<=previous))return null;
    items.push(decoded);previous=decoded.defectId;
  }
  if(raw.nextAfter!==null&&(items.length!==20||raw.nextAfter!==previous))return null;
  return {items,nextAfter:raw.nextAfter};
}
export function decodeDefectDetail(raw:unknown,s:VehicleScope,defectId:string){
  if(!record(raw)||!record(raw.scope)||!matches(raw.scope,s)||raw.scope.defectId!==defectId||!record(raw.defect))return null;
  const d=summary(raw.defect,s,raw.version);
  if(!d||d.defectId!==defectId||!Array.isArray(raw.defect.history)||raw.defect.history.length!==d.version)return null;
  const history:DefectHistoryItem[]=[];let previous=-1;
  for(const item of raw.defect.history){
    if(!record(item)||typeof item.kind!=='string'||!['reported','triaged','assigned','deferred','repair_started','repair_reported','confirmed','reopened'].includes(item.kind)||
      !stamp(item.atMs)||item.atMs<previous||(item.reason!==undefined&&!note(item.reason))||
      (item.description!==undefined&&!note(item.description)))return null;
    history.push({kind:item.kind,atMs:item.atMs,reason:item.reason as string|undefined,description:item.description as string|undefined});
    previous=item.atMs;
  }
  return {...d,history};
}
export function filterDefectPage(items:readonly DefectSummary[],filter:{status:Status|'all';priority:Priority|'all';overdue:boolean;query:string}){
  const q=filter.query.trim().toLocaleLowerCase('ru-RU');
  return items.filter(v=>(filter.status==='all'||v.status===filter.status)&&
    (filter.priority==='all'||v.priority===filter.priority)&&(!filter.overdue||v.overdue)&&
    (!q||v.description.toLocaleLowerCase('ru-RU').includes(q)));
}
