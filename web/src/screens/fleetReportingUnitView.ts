export type UnitKind='branch'|'base'|'group';
export const unitLabels={branch:'Филиал',base:'Ремонтная база',group:'Группа'} as const;
type Change<T>={atMs:number;eventId:string;value:T};
export type Unit={unitId:string;kind:UnitKind;parentId:string|null;label:string;createdAtMs:number;archivedAtMs:number|null;
  recordedResponsibleMembershipId:string|null;labels:Change<string>[];responsibles:Change<string|null>[]};
export type Registry={organizationId:string;version:number;lastEventAtMs:number|null;units:Unit[];
  vehicles:{vehicleId:string;currentUnitId:string|null;assignments:Change<string|null>[]}[]};
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const uint=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const stamp=(v:unknown):v is number=>uint(v)&&v<=8640000000000000;
const label=(v:unknown):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=120;
const nullableId=(v:unknown):v is string|null=>v===null||uuid(v);
function changes<T>(raw:unknown,valid:(v:unknown)=>v is T,from:number,to:number,seen:Set<string>):Change<T>[]|null{
  if(!Array.isArray(raw)||raw.length>20000)return null;
  let previous=from;const result:Change<T>[]=[];
  for(const x of raw){
    if(!rec(x)||!stamp(x.atMs)||x.atMs<previous||x.atMs>to||!uuid(x.eventId)||seen.has(x.eventId)||!valid(x.value))return null;
    if(result.length&&result[result.length-1].value===x.value)return null;
    seen.add(x.eventId);previous=x.atMs;result.push({atMs:x.atMs,eventId:x.eventId,value:x.value});
  }
  return result;
}
export function decodeReportingUnits(raw:unknown,org:string):Registry|null{
  if(!rec(raw)||!uuid(org)||raw.organizationId!==org||raw.accessGranted!==false||raw.employmentChanged!==false||
    !uint(raw.version)||raw.version>20000||(raw.lastEventAtMs!==null&&!stamp(raw.lastEventAtMs))||
    (raw.version===0)!==(raw.lastEventAtMs===null)||!Array.isArray(raw.units)||raw.units.length>2000||
    !Array.isArray(raw.vehicles)||raw.vehicles.length>5000)return null;
  const last=raw.lastEventAtMs??0,units:Unit[]=[],seen=new Set<string>(),byId=new Map<string,Unit>();
  for(const u of raw.units){
    if(!rec(u)||!uuid(u.unitId)||byId.has(u.unitId)||!['branch','base','group'].includes(String(u.kind))||!nullableId(u.parentId)||
      !stamp(u.createdAtMs)||u.createdAtMs>last||(u.archivedAtMs!==null&&(!stamp(u.archivedAtMs)||u.archivedAtMs<u.createdAtMs||u.archivedAtMs>last))||
      !label(u.label)||!nullableId(u.recordedResponsibleMembershipId))return null;
    const end=u.archivedAtMs??last,labels=changes(u.labels,label,u.createdAtMs,end,seen),responsibles=changes(u.responsibles,nullableId,u.createdAtMs,end,seen);
    if(!labels?.length||labels[0].atMs!==u.createdAtMs||labels[labels.length-1].value!==u.label||!responsibles||
      (responsibles[responsibles.length-1]?.value??null)!==u.recordedResponsibleMembershipId||(u.archivedAtMs!==null&&u.recordedResponsibleMembershipId!==null))return null;
    const item={unitId:u.unitId,kind:u.kind as UnitKind,parentId:u.parentId,label:u.label,createdAtMs:u.createdAtMs,archivedAtMs:u.archivedAtMs,
      recordedResponsibleMembershipId:u.recordedResponsibleMembershipId,labels,responsibles};
    units.push(item);byId.set(item.unitId,item);
  }
  for(const u of units){
    if(u.parentId===null)continue;const p=byId.get(u.parentId);
    if(!p||p.unitId===u.unitId||p.createdAtMs>u.createdAtMs||u.kind==='branch'||p.kind==='group'||
      (u.kind==='base'&&p.kind!=='branch')||(p.archivedAtMs!==null&&(u.archivedAtMs===null||u.archivedAtMs>p.archivedAtMs)))return null;
  }
  const vehicles:Registry['vehicles']=[],vehicleIds=new Set<string>();
  for(const v of raw.vehicles){
    if(!rec(v)||!uuid(v.vehicleId)||vehicleIds.has(v.vehicleId)||!nullableId(v.currentUnitId))return null;
    const a=changes(v.assignments,nullableId,0,last,seen);
    if(!a?.length||a[a.length-1].value!==v.currentUnitId)return null;
    for(const [i,x] of a.entries()){
      if(x.value===null)continue;const u=byId.get(x.value),to=a[i+1]?.atMs??last;
      if(!u||u.createdAtMs>x.atMs||(u.archivedAtMs!==null&&(to>u.archivedAtMs||i===a.length-1)))return null;
    }
    vehicleIds.add(v.vehicleId);vehicles.push({vehicleId:v.vehicleId,currentUnitId:v.currentUnitId,assignments:a});
  }
  if(seen.size+units.filter(u=>u.archivedAtMs!==null).length!==raw.version)return null;
  return {organizationId:org,version:raw.version,lastEventAtMs:raw.lastEventAtMs,units,vehicles};
}
export type Kind='unit_created'|'unit_renamed'|'unit_archived'|'vehicle_assigned'|'responsible_changed';
export const actionLabels:Record<Kind,string>={unit_created:'Создать подразделение',unit_renamed:'Переименовать',unit_archived:'Архивировать',
  vehicle_assigned:'Закрепить или перевести ТС',responsible_changed:'Назначить или снять ответственного'};
export type Choice={id:string;label:string};
export type Choices={vehicles:readonly Choice[];memberships:readonly Choice[]};
export type Draft={kind:Kind;unitId:string;unitKind:UnitKind;parentId:string;label:string;vehicleId:string;membershipId:string;reason:string};
export type Command={eventId:string;expectedVersion:number;action:Record<string,unknown>&{kind:Kind}};
export function buildReportingUnitCommand(r:Registry,d:Draft,allowed:readonly Kind[],c:Choices,eventId:string,newId:string):Command|null{
  if(!uuid(eventId)||r.version>=20000||!allowed.includes(d.kind))return null;
  const live=(id:string)=>r.units.find(u=>u.unitId===id&&u.archivedAtMs===null);
  const u=live(d.unitId),reason=d.reason.trim(),name=d.label.trim();
  let action:Command['action'];
  switch(d.kind){
    case 'unit_created':{
      const p=d.parentId?live(d.parentId):null;
      if(!uuid(newId)||r.units.some(x=>x.unitId===newId)||!label(name)||!['branch','base','group'].includes(d.unitKind)||
        (d.parentId&&!p)||(p&&(d.unitKind==='branch'||p.kind==='group'||(d.unitKind==='base'&&p.kind!=='branch'))))return null;
      action={kind:d.kind,unitId:newId,unitKind:d.unitKind,parentId:p?.unitId??null,label:name};break;
    }
    case 'unit_renamed':
      if(!u||!label(name)||name===u.label) return null;
      action={kind:d.kind,unitId:u.unitId,label:name,reason};break;
    case 'unit_archived':
      if(!u||u.recordedResponsibleMembershipId!==null||r.units.some(x=>x.parentId===u.unitId&&x.archivedAtMs===null)||
        r.vehicles.some(v=>v.currentUnitId===u.unitId))return null;
      action={kind:d.kind,unitId:u.unitId,reason};break;
    case 'vehicle_assigned':{
      if(!uuid(d.vehicleId)||!c.vehicles.some(x=>x.id===d.vehicleId)||(d.unitId&&!u))return null;
      const v=r.vehicles.find(x=>x.vehicleId===d.vehicleId),target=u?.unitId??null;
      if(v&&v.currentUnitId===target)return null;
      action={kind:d.kind,vehicleId:d.vehicleId,unitId:target,reason};break;
    }
    case 'responsible_changed':{
      if(!u||(d.membershipId&&(!uuid(d.membershipId)||!c.memberships.some(x=>x.id===d.membershipId)))||
        (u.responsibles.length&&u.recordedResponsibleMembershipId===(d.membershipId||null)))return null;
      action={kind:d.kind,unitId:u.unitId,membershipId:d.membershipId||null,reason};break;
    }
    default:return null;
  }
  if(d.kind!=='unit_created'&&(!reason||reason.length>2000))return null;
  return {eventId,expectedVersion:r.version,action};
}
const canonical=(v:Record<string,unknown>)=>JSON.stringify(Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])));
export function verifyReportingUnitAck(raw:unknown,org:string,c:Command){
  if(!rec(raw)||!rec(raw.scope)||raw.scope.organizationId!==org||raw.eventId!==c.eventId||!rec(raw.event))return null;
  const r=decodeReportingUnits(raw.registry,org),{id,actorId,atMs,...payload}=raw.event;
  if(!r||r.version<c.expectedVersion+1||id!==c.eventId||!uuid(actorId)||!stamp(atMs)||atMs>(r.lastEventAtMs??0)||
    canonical(payload)!==canonical(c.action))return null;
  return r;
}
