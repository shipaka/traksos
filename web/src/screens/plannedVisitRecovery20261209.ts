/** Keep an invalid raw input invalid rather than silently changing the value. */
export function rawWholeNumber(raw:string,min:number,max:number):number|null{
  if(!/^\d+$/.test(raw))return null;
  const n=Number(raw);
  return Number.isSafeInteger(n)&&n>=min&&n<=max?n:null;
}
