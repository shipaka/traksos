export function validWholeExtra(value:unknown,min:number,max:number){
 const raw=typeof value==='number'?String(value):typeof value==='string'?value:'';
 if(!/^\d+$/.test(raw))return false;
 const n=Number(raw);return Number.isSafeInteger(n)&&n>=min&&n<=max;
}
export function tariffHint(raw:unknown,tier:string):{callOut:number;hour:number}|null{
 if(!raw||typeof raw!=='object')return null;
 const tiers=(raw as {tiers?:unknown}).tiers;
 if(!tiers||typeof tiers!=='object'||!Object.prototype.hasOwnProperty.call(tiers,tier))return null;
 const v=(tiers as Record<string,unknown>)[tier];
 if(!v||typeof v!=='object')return null;
 const {callOut,hour}=v as {callOut?:unknown;hour?:unknown};
 return typeof callOut==='number'&&Number.isFinite(callOut)&&callOut>=0&&typeof hour==='number'&&Number.isFinite(hour)&&hour>=0?{callOut,hour}:null;
}
export function performerKindLabel(kind:string){return kind==='tow'?'эвакуатор':kind==='ecu'?'стационарный ремонтник ЭБУ':'мастер';}
const validTime=(t:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const times=Array.from({length:48},(_,i)=>String(Math.floor(i/2)).padStart(2,'0')+':'+(i%2?'30':'00')).concat('23:59');
export function scheduleTimeOptions(current:string,min?:string,strict=false,stopBeforeLast=false){
 return [...new Set([...times,...(validTime(current)?[current]:[])])].sort().filter(t=>(!stopBeforeLast||t<'23:59')&&(!min||(strict?t>min:t>=min)));
}
type ScheduleTimes={from:string;to:string;phoneTo:string};
export function adjustScheduleStart(s:ScheduleTimes,from:string):ScheduleTimes{
 const to=s.to>from?s.to:scheduleTimeOptions(s.to,from,true)[0]??s.to;
 return {from,to,phoneTo:s.phoneTo>=to?s.phoneTo:to};
}
export function adjustScheduleEnd(s:ScheduleTimes,to:string):ScheduleTimes{return {...s,to,phoneTo:s.phoneTo<to?to:s.phoneTo};}
export function hasWorkingDay(days:Record<string,boolean>){return ['mon','tue','wed','thu','fri','sat','sun'].some(k=>days?.[k]===true);}
type Car={brand:string;plate:string};
export function carRemovalPrompt(car:Car,today:string,next?:Car){
 return 'Убрать машину '+car.brand+' · '+car.plate+'?'+(car.plate===today&&next?' Клиентам будет показана другая машина: '+next.brand+' · '+next.plate+'.':'');
}
