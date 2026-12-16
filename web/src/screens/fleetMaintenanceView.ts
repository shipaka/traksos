export type MaintenanceKind = 'maintenance' | 'inspection';
export type MaintenanceDate = {id:string; kind:MaintenanceKind; dueOn:string|null; source:'owner_confirmed'};
export const maintenanceKinds: readonly MaintenanceKind[] = ['maintenance','inspection'];
export const maintenanceDateMin='1900-01-01', maintenanceDateMax='9999-12-24';
const object = (v:unknown): v is Record<string,unknown> => typeof v==='object' && v!==null && !Array.isArray(v);

export function validMaintenanceDate(value:unknown): value is string {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000-')) return false;
  const time=Date.parse(value+'T00:00:00.000Z');
  return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value;
}

export function decodeMaintenanceDates(value:unknown): MaintenanceDate[] {
  if(!object(value)||!Array.isArray(value.items)||value.items.length>2) throw new Error('Некорректный ответ о сроках');
  const seen=new Set<string>();
  return value.items.map(v=>{
    if(!object(v)||(v.kind!=='maintenance'&&v.kind!=='inspection')||seen.has(v.kind)||
       typeof v.id!=='string'||!/^[1-9][0-9]{0,18}$/.test(v.id)||(v.id.length===19&&v.id>'9223372036854775807')||
       (v.dueOn!==null&&(!validMaintenanceDate(v.dueOn)||v.dueOn<maintenanceDateMin||v.dueOn>maintenanceDateMax))||v.source!=='owner_confirmed')
      throw new Error('Некорректный ответ о сроках');
    seen.add(v.kind);
    return {id:v.id,kind:v.kind,dueOn:v.dueOn,source:v.source};
  });
}

export function maintenanceDateEdit(kind:MaintenanceKind, input:string, current:MaintenanceDate|undefined) {
  if(input!==''&&(!validMaintenanceDate(input)||input<maintenanceDateMin||input>maintenanceDateMax)) throw new Error('Укажите существующую дату от 01.01.1900 до 24.12.9999');
  if(current&&current.kind!==kind) throw new Error('Дата относится к другому виду обслуживания');
  return {kind,dueOn:input||null,expectedRevisionId:current?.id??null};
}

export function parseReminderDays(input:string): number[] {
  if(input.trim()==='') return [];
  const parts=input.split(',').map(p=>p.trim());
  if(parts.length>12||parts.some(p=>!/^\d{1,3}$/.test(p)||Number(p)>366))
    throw new Error('Укажите до 12 целых чисел от 0 до 366 через запятую');
  return [...new Set(parts.map(Number))].sort((a,b)=>b-a);
}

export function decodeReminderDays(value:unknown): number[] {
  if(!object(value)||!Array.isArray(value.leadDays)||value.leadDays.length>12||
     value.leadDays.some((n:unknown)=>typeof n!=='number'||!Number.isInteger(n)||n<0||n>366))
    throw new Error('Некорректный ответ о напоминаниях');
  const days=value.leadDays as number[];
  if(days.some((n,i)=>i>0&&days[i-1]<=n)) throw new Error('Некорректный ответ о напоминаниях');
  return days;
}
