export const STO_QUESTION_LIMIT=300;
export function validStoClock(value:unknown):value is string {
  return typeof value==='string' && /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(value);
}
export function validStoQuestion(value:unknown):value is string {
  return typeof value==='string'&&value.trim().length>=3&&value.length<=STO_QUESTION_LIMIT;
}
export function stoBookingClock(value:unknown,invalid=false):string {
  if(invalid||(value!=null&&value!==''&&!validStoClock(value)))return ' · Время требует уточнения';
  return validStoClock(value)?' к '+value:'';
}
export function stoReplyClock(booking:{whenTime?:unknown;whenTimeInvalid?:boolean;acceptTime?:unknown;acceptTimeInvalid?:boolean},confirmedOnly=false):string {
  if(booking.acceptTime||booking.acceptTimeInvalid||confirmedOnly)return stoBookingClock(booking.acceptTime,booking.acceptTimeInvalid);
  return stoBookingClock(booking.whenTime,booking.whenTimeInvalid);
}
