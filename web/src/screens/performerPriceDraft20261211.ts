// Keep malformed input visible rather than silently deleting signs or punctuation.
// Valid digits use a number, retaining the existing numeric API and CAS comparisons.
export function wholeExtraDraft(raw:string):number|string {
  if(!/^\d+$/.test(raw))return raw;
  const n=Number(raw);
  return Number.isSafeInteger(n)?n:raw;
}
export function validWholeExtra(value:unknown,min:number,max:number):boolean {
  if(typeof value==='string'&&!/^\d+$/.test(value))return false;
  if(typeof value!=='number'&&typeof value!=='string')return false;
  const n=Number(value);
  return Number.isSafeInteger(n)&&n>=min&&n<=max;
}
export function tariffHint(raw:unknown,tier:string):{callOut:number;hour:number}|null {
  if(!raw||typeof raw!=='object')return null;
  const tiers=(raw as Record<string,unknown>).tiers;
  if(!tiers||typeof tiers!=='object'||!Object.prototype.hasOwnProperty.call(tiers,tier))return null;
  const value=(tiers as Record<string,unknown>)[tier];
  if(!value||typeof value!=='object')return null;
  const {callOut,hour}=value as Record<string,unknown>;
  if(typeof callOut!=='number'||typeof hour!=='number'||!Number.isSafeInteger(callOut)||!Number.isSafeInteger(hour)||callOut<0||hour<0)return null;
  return {callOut,hour};
}
export function extraErrorTab(key:string):'take'|'prices' {
  return key==='maxMass'?'take':'prices';
}
