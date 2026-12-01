// Independent browser-side validation of the scoped schedule snapshot.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const dayMs=86400000,offset=10800000,minute=60000;
const fail=():never=>{throw Error('Некорректный график сотрудников');};
const obj=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:fail();
const id=(x:unknown):string=>typeof x==='string'&&uuid.test(x)?x:fail();
const int=(x:unknown,min:number,max:number):number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max?x:fail();
export type ShiftInterval={fromMinute:number;untilMinute:number};
export function scheduleDays(asOf:string){
  const n=Date.parse(asOf);if(!Number.isFinite(n))return fail();
  const first=Math.floor((n+offset)/dayMs)*dayMs;
  return Array.from({length:32},(_,i)=>new Date(first+i*dayMs).toISOString().slice(0,10));
}
export function parseIntervals(raw:unknown):ShiftInterval[]{
  if(!Array.isArray(raw)||raw.length>8)return fail();
  let end=0;
  return raw.map(x=>{
    const i=obj(x),fromMinute=int(i.fromMinute,0,1439),untilMinute=int(i.untilMinute,1,1440);
    if(fromMinute<end||untilMinute<=fromMinute)return fail();
    end=untilMinute;return {fromMinute,untilMinute};
  });
}
export function minuteInput(s:string,allowEnd:boolean){
  if(allowEnd&&s==='24:00')return 1440;
  if(!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(s))return fail();
  return Number(s.slice(0,2))*60+Number(s.slice(3));
}
export const formatMinute=(n:number)=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
export function decodeWorkerSchedules(raw:unknown,workers:readonly {id:string}[],assignments:readonly {workerId:string|null;from:string;until:string}[],asOf:string){
  const days=scheduleDays(asOf),now=Date.parse(asOf);
  if(!Array.isArray(raw)||raw.length!==workers.length)return fail();
  const seen=new Set<string>();
  return raw.map(v=>{
    const s=obj(v),workerId=id(s.workerId),membershipId=id(s.membershipId);
    if(seen.has(workerId)||!workers.some(w=>w.id===workerId)||!Array.isArray(s.days)||s.days.length!==32)return fail();
    seen.add(workerId);
    const own=assignments.filter(a=>a.workerId===workerId);
    return {workerId,membershipId,days:s.days.map((rawDay:unknown,i:number)=>{
      const d=obj(rawDay),day=days[i],revision=int(d.revision,0,2147483647);
      if(d.day!==day||typeof d.canEdit!=='boolean'||(revision===2147483647&&d.canEdit))return fail();
      const state=d.state;
      if(state!=='work'&&state!=='off'&&state!=='unknown')return fail();
      const intervals=parseIntervals(d.intervals);
      if(state==='work'?(!intervals.length||revision===0):intervals.length!==0)return fail();
      if(state==='off'&&revision===0)return fail();
      if(state==='unknown'&&revision>0&&d.canEdit)return fail();
      const start=Date.parse(day+'T00:00:00+03:00'),end=start+dayMs,cut=Math.max(start,now);
      const clip=(a:number,b:number)=>Math.max(0,Math.min(end,b)-Math.max(cut,a));
      let plannedMs=0,outsideMs=0;
      for(const a of own){
        const from=Date.parse(a.from),until=Date.parse(a.until),duration=clip(from,until);
        plannedMs+=duration;
        outsideMs+=duration-intervals.reduce((sum,t)=>sum+Math.max(0,Math.min(end,until,start+t.untilMinute*minute)-Math.max(cut,from,start+t.fromMinute*minute)),0);
      }
      const shiftMs=state==='unknown'?null:intervals.reduce((sum,t)=>sum+clip(start+t.fromMinute*minute,start+t.untilMinute*minute),0);
      const outside=state==='unknown'?null:outsideMs;
      if(d.shiftMs!==shiftMs||d.plannedMs!==plannedMs||d.outsideMs!==outside||d.coverage!==(state==='unknown'?'unknown':'recorded'))return fail();
      return {day,revision,state,intervals,canEdit:d.canEdit,shiftMs,plannedMs,outsideMs:outside};
    })};
  });
}
export type WorkerSchedules=ReturnType<typeof decodeWorkerSchedules>;
export type ScheduleDay=WorkerSchedules[number]['days'][number];
export function loadLabel(d:ScheduleDay){
  if(d.shiftMs===null)return 'График неизвестен';
  if(d.outsideMs!==null&&d.outsideMs>0)return 'Есть назначения вне графика';
  if(d.plannedMs>d.shiftMs)return 'План превышает рабочее время';
  if(d.shiftMs>0&&d.plannedMs===d.shiftMs)return 'Планом занято всё оставшееся рабочее время';
  if(d.state==='off')return 'Выходной';
  return 'Рабочий график задан';
}
