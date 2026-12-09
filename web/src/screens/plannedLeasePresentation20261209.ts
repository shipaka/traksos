export function plannedMinuteError(raw:string):string{
  if(!raw)return '';
  return /^\d+$/.test(raw)&&Number(raw)>=1&&Number(raw)<=1440?'':'Дорога — от 1 до 1440 целых минут.';
}
export function plannedPriceStillFuture(startsAt:string,buffers:{prepMinutes:number;travelMinutes:number}|undefined,now:number):boolean{
  const starts=Date.parse(startsAt);
  const minutes=buffers?buffers.prepMinutes+buffers.travelMinutes:0;
  return Number.isFinite(starts)&&Number.isFinite(now)&&Number.isSafeInteger(minutes)&&minutes>=0&&starts-minutes*60000>now;
}
