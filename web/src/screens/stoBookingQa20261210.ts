// Presentation and validation only; the server separately checks booking time.
export function validStoClock(value: unknown): value is string {
  return typeof value==='string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}
export function stoClockLabel(value:unknown, invalid=false): string {
  if(invalid || (value!=null && value!=='' && !validStoClock(value)))return 'Время требует уточнения';
  return validStoClock(value)?value:'';
}
export function validStoQuestion(value:string):boolean {
  return value.trim().length>=3 && value.length<=300;
}
export function stoStage(status:string):string {
  if(status==='waiting_part')return 'in_work';
  if(['invoiced','closed','disputed'].includes(status))return 'ready';
  return status;
}
export function tabNeighbor(keys:readonly string[], active:string, key:string):string|undefined {
  const i=keys.indexOf(active);
  if(i<0||!keys.length)return;
  if(key==='Home')return keys[0];
  if(key==='End')return keys[keys.length-1];
  if(key==='ArrowRight')return keys[(i+1)%keys.length];
  if(key==='ArrowLeft')return keys[(i+keys.length-1)%keys.length];
}
export function requiresWriteReadback(status:number,code:string):boolean {
  return code!=='session_changed' && code!=='request_aborted' && (status===0||status===409||status>=500);
}
