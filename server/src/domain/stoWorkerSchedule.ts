import {z} from 'zod';
const uuid=z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const dayMs=86400000,minuteMs=60000,offset=10800000;
export const shiftDayStart=(day:string)=>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error('invalid day');
  const n=Date.parse(day+'T00:00:00.000Z');
  if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==day)throw Error('invalid day');
  return n-offset;
};
export const moscowDay=(ms:number)=>new Date(ms+offset).toISOString().slice(0,10);
export const shiftInterval=z.object({fromMinute:z.number().int().min(0).max(1439),
  untilMinute:z.number().int().min(1).max(1440)}).strict();
export type ShiftInterval=z.infer<typeof shiftInterval>;
export type ShiftDay={day:string;state:'work'|'off';intervals:ShiftInterval[]};
export function validShiftDay(d:ShiftDay){
  shiftDayStart(d.day);
  if(!Array.isArray(d.intervals)||d.intervals.length>8||!['work','off'].includes(d.state)||
    (d.state==='off'?d.intervals.length!==0:d.intervals.length===0))throw Error('invalid shift');
  let end=0;
  for(const raw of d.intervals){
    const i=shiftInterval.parse(raw);
    if(i.fromMinute<end||i.fromMinute>=i.untilMinute)throw Error('overlapping or invalid shift');
    end=i.untilMinute;
  }
  return d;
}
const command=z.object({organizationId:uuid,centerId:uuid,periodId:uuid,workerId:uuid,
  requestId:uuid,expectedMembershipId:uuid,expectedRevision:z.number().int().min(0).max(2147483646),
  day:z.string(),state:z.enum(['work','off']),intervals:z.array(shiftInterval).max(8)}).strict();
export type ShiftCommand=z.infer<typeof command>;
export function parseShiftCommand(x:unknown):ShiftCommand{return validShiftDay(command.parse(x)) as ShiftCommand;}
export type ScheduleCoverage='covered'|'outside_shift'|'unknown';
export function scheduleCoverage(days:readonly ShiftDay[],from:number,until:number):ScheduleCoverage{
  if(!Number.isSafeInteger(from)||!Number.isSafeInteger(until)||from>=until||until-from>31*dayMs)throw Error('invalid coverage interval');
  const map=new Map<string,ShiftDay>();
  for(const d of days){validShiftDay(d);if(map.has(d.day))throw Error('duplicate shift day');map.set(d.day,d);}
  let missing=false;
  for(let t=from;t<until;){
    const day=moscowDay(t),start=shiftDayStart(day),end=Math.min(start+dayMs,until),d=map.get(day);
    if(!d)missing=true;
    else{
      let cursor=t;
      for(const i of d.intervals){
        const a=start+i.fromMinute*minuteMs,b=start+i.untilMinute*minuteMs;
        if(b<=cursor)continue;
        if(a>cursor)break;
        cursor=Math.max(cursor,b);
        if(cursor>=end)break;
      }
      if(cursor<end)return 'outside_shift';
    }
    t=end;
  }
  return missing?'unknown':'covered';
}
export function shiftDayLoad(day:ShiftDay|null,assignments:readonly {from:number;until:number}[],date:string,asOf:number){
  const start=shiftDayStart(date),end=start+dayMs,now=Math.max(start,asOf);
  if(day&&day.day!==date)throw Error('invalid day binding');
  if(day)validShiftDay(day);
  const clip=(a:number,b:number)=>Math.max(0,Math.min(end,b)-Math.max(now,a));
  let plannedMs=0,outsideMs=0;
  for(const a of assignments){
    if(!Number.isSafeInteger(a.from)||!Number.isSafeInteger(a.until)||a.from>=a.until)throw Error('invalid assignment');
    const duration=clip(a.from,a.until);plannedMs+=duration;
    if(day)outsideMs+=duration-day.intervals.reduce((s,i)=>s+Math.max(0,
      Math.min(end,a.until,start+i.untilMinute*minuteMs)-Math.max(now,a.from,start+i.fromMinute*minuteMs)),0);
  }
  return {shiftMs:day?day.intervals.reduce((s,i)=>s+clip(start+i.fromMinute*minuteMs,start+i.untilMinute*minuteMs),0):null,
    plannedMs,outsideMs:day?outsideMs:null,coverage:day?'recorded' as const:'unknown' as const};
}
