/** Keep an invalid raw input invalid rather than silently changing the value. */
export function rawWholeNumber(raw:string,min:number,max:number):number|null{
  if(!/^\d+$/.test(raw))return null;
  const n=Number(raw);
  return Number.isSafeInteger(n)&&n>=min&&n<=max?n:null;
}
/** Browser clock is a preflight only; the server validates every write. */
export function plannedSlotOpen(startsAt:string,now:number,minutesBefore=0):boolean{
  const starts=Date.parse(startsAt);
  return Number.isFinite(starts)&&Number.isFinite(now)&&Number.isSafeInteger(minutesBefore)&&minutesBefore>=0&&starts-minutesBefore*60000>now;
}
