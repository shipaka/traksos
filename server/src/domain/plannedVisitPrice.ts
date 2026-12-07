// Explicit proposed buffers only; no routing, no availability inference.
export type PlannedBuffers={prepMinutes:number;travelMinutes:number;afterMinutes:number};
export function bufferedVisit(start:string,end:string,buffers:PlannedBuffers,minPrep:number,now:number){
  const a=Date.parse(start),b=Date.parse(end);
  const minutes=[buffers.prepMinutes,buffers.travelMinutes,buffers.afterMinutes];
  if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a||!Number.isFinite(now)||
    !Number.isSafeInteger(minPrep)||minPrep<0||
    minutes.some(v=>!Number.isSafeInteger(v)||v<0||v>1440)||
    buffers.prepMinutes<minPrep||buffers.travelMinutes<1||buffers.afterMinutes<1)
    throw new RangeError('Укажите время сборов, дороги и запас после работ');
  const from=a-(buffers.prepMinutes+buffers.travelMinutes)*60000,to=b+buffers.afterMinutes*60000;
  if(from<=now||to-from>48*3600000)
    throw new RangeError('Интервал с буферами должен начинаться в будущем и длиться не более 48 часов');
  return {startsAt:new Date(from).toISOString(),endsAt:new Date(to).toISOString(),prepMinutes:buffers.prepMinutes,travelMinutes:buffers.travelMinutes,afterMinutes:buffers.afterMinutes};
}
export function visitPrice(callOut:number,hour:number|null,fee:number,limits:{floor:number;ceil:number}){
  const amount=(v:number)=>Number.isSafeInteger(v)&&v>=0;
  if(!amount(callOut)||!amount(limits.floor)||!amount(limits.ceil)||limits.floor>limits.ceil||
    callOut<limits.floor||callOut>limits.ceil||(hour!==null&&!amount(hour))||
    !amount(fee)||fee>500000||!Number.isSafeInteger(callOut+fee))
    throw new RangeError('Цена вне допустимого диапазона');
  return {callOut,hour,clientFee:fee,callOutWithFee:callOut+fee};
}
