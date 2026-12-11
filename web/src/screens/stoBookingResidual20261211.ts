// Booking presentation and write-recovery policies; server validates independently.
export function validStoClock(value:unknown):value is string {
  return typeof value==='string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}
export function stoClockLabel(value:unknown,invalid=false):string {
  if(invalid || (value!=null && value!=='' && !validStoClock(value)))return 'Время требует уточнения';
  return validStoClock(value)?value:'';
}
export function stoClockSuffix(value:unknown,invalid=false):string {
  const label=stoClockLabel(value,invalid);
  return label?(validStoClock(label)?' к ':' · ')+label:'';
}
export function stoBookingSuffix(booking:{acceptTime?:unknown;whenTime?:unknown;acceptTimeInvalid?:boolean;whenTimeInvalid?:boolean}):string {
  if(booking.acceptTimeInvalid)return stoClockSuffix(null,true);
  return booking.acceptTime?stoClockSuffix(booking.acceptTime):stoClockSuffix(booking.whenTime,booking.whenTimeInvalid);
}
export function validStoQuestion(value:unknown):value is string {
  return typeof value==='string'&&value.trim().length>=3&&value.length<=300;
}
export function stoStage(status:string):string {
  return status==='waiting_part'?'in_work':status;
}
export function tabNeighbor(keys:readonly string[],active:string,key:string):string|undefined {
  const i=keys.indexOf(active);
  if(i<0||!keys.length)return;
  if(key==='Home')return keys[0];
  if(key==='End')return keys[keys.length-1];
  if(key==='ArrowRight')return keys[(i+1)%keys.length];
  if(key==='ArrowLeft')return keys[(i+keys.length-1)%keys.length];
}
export function uncertainStoWrite(status:number,code:string):boolean {
  return code!=='session_changed'&&code!=='request_aborted'&&(status===0||status===409||status>=500);
}
export function bookingChanged(fresh:any,previous:{id:string;status:string;clarifyQ:string|null}):boolean {
  return !!fresh&&String(fresh.id)===previous.id&&typeof fresh.status==='string'&&
    (fresh.status!==previous.status||(fresh.clarifyQ??null)!==previous.clarifyQ);
}
