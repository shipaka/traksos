import {decodeWorkerSchedules} from './stoWorkerScheduleView.ts';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const fail=():never=>{throw Error('Некорректные данные ресурсов');};
const obj=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:fail();
const id=(x:unknown):string=>typeof x==='string'&&UUID.test(x)?x:fail();
const nullableId=(x:unknown)=>x===null?null:id(x);
const iso=(x:unknown):string=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x?x:fail();
const label=(x:unknown,n:number):string=>typeof x==='string'&&x.trim().length>0&&x.length<=n?x:fail();
const enumValue=<T extends string>(x:unknown,values:readonly T[]):T=>typeof x==='string'&&values.includes(x as T)?x as T:fail();
const array=(x:unknown,n:number):unknown[]=>Array.isArray(x)&&x.length<=n?x:fail();
const unique=<T extends {id:string}>(xs:T[])=>new Set(xs.map(x=>x.id)).size===xs.length?xs:fail();
export const workLabels={electric:'Электрика',air:'Пневматика',engine:'Двигатель',gearbox:'КПП',brakes:'Тормоза',chassis:'Ходовая',tires:'Шины',hydraulics:'Гидравлика',ecu:'ЭБУ',heater:'Отопитель',other:'Прочее'} as const;
type Kind=keyof typeof workLabels;
const kinds=Object.keys(workLabels) as Kind[];
export const bayLabels={free_observed:'Отмечен свободным',occupied_observed:'Отмечен занятым',unavailable_observed:'Недоступен',unknown:'Нет свежих данных',conflict:'Противоречивые данные'} as const;
const planStates=['unknown','conflict','reserved_now','future_reservations','none_recorded'] as const;
export function decodeResources(raw:unknown,organizationId:string,centerId:string){
  const x=obj(raw);
  if(x.organizationId!==id(organizationId)||x.centerId!==id(centerId)||x.canAutoBook!==false)return fail();
  const periodId=id(x.periodId),asOf=iso(x.asOf);
  const bays=unique(array(x.bays,500).map(v=>{
    const b=obj(v),observedAt=b.observedAt===null?null:b.observedAt;
    if(observedAt!==null&&(typeof observedAt!=='number'||!Number.isSafeInteger(observedAt)||observedAt<0||observedAt>Date.parse(asOf)))return fail();
    return {id:id(b.bayId),label:label(b.label,120),state:enumValue(b.state,Object.keys(bayLabels) as (keyof typeof bayLabels)[]),
      plan:enumValue(b.plan,planStates),observationId:nullableId(b.observationId),observedAt};
  }));
  const workers=unique(array(x.workers,200).map(v=>{
    const w=obj(v),ws=array(w.kinds,11).map(k=>enumValue(k,kinds));
    if(new Set(ws).size!==ws.length)return fail();
    return {id:id(w.id),name:label(w.name,120),kinds:ws};
  }));
  const bookings=unique(array(x.bookings,500).map(v=>{
    const b=obj(v);return {id:id(b.id),number:label(b.number,40),status:enumValue(b.status,['expected','arrived','diagnostics','in_work','waiting_part','agreeing','ready'])};
  }));
  function interval(v:unknown){
    const p=obj(v),from=iso(p.from),until=iso(p.until);
    if(from>=until||until<=asOf)return fail();
    return {p,id:id(p.id),bookingId:id(p.bookingId),from,until};
  }
  const plans=unique(array(x.plans,500).map(v=>{
    const {p,...a}=interval(v);return {...a,bayId:id(p.bayId)};
  }));
  const assignments=unique(array(x.assignments,500).map(v=>{
    const {p,...a}=interval(v),workerId=nullableId(p.workerId);
    if(workerId&&!workers.some(w=>w.id===workerId))return fail();
    return {...a,workerId,kind:enumValue(p.kind,kinds)};
  }));
  const usedBays=new Set<string>(),usedWorkers=new Set<string>();
  const jointPlans=unique(array(x.jointPlans,500).map(v=>{
    const p=obj(v),bookingId=id(p.bookingId),bayPlanId=id(p.bayPlanId),assignmentId=id(p.assignmentId);
    const b=plans.find(x=>x.id===bayPlanId),w=assignments.find(x=>x.id===assignmentId);
    if(!b||!w||usedBays.has(bayPlanId)||usedWorkers.has(assignmentId)||b.bookingId!==bookingId||
      w.bookingId!==bookingId||b.from!==w.from||b.until!==w.until||p.canChange!==(b.from>asOf))return fail();
    usedBays.add(bayPlanId);usedWorkers.add(assignmentId);
    return {id:id(p.id),bookingId,bayPlanId,assignmentId,canChange:b.from>asOf,
      bayId:b.bayId,workerId:w.workerId,kind:w.kind,from:b.from,until:b.until};
  }));
  const schedules=decodeWorkerSchedules(x.schedules,workers,assignments,asOf);
  return {organizationId,centerId,periodId,asOf,bays,workers,bookings,plans,assignments,jointPlans,schedules};
}
export type ResourceView=ReturnType<typeof decodeResources>;
export function moscowIso(v:string){
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v))return fail();
  const t=Date.parse(v+':00+03:00');
  if(!Number.isFinite(t)||new Date(t+10800000).toISOString().slice(0,16)!==v)return fail();
  return new Date(t).toISOString();
}
