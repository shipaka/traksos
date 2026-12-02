/** Decoder for the fixed, already authorized D report. No storage or network here. */
export interface ObservedLtvView {
  status:"observed"; methodology:"observed-ltv-v1"; releaseId:string; currency:"RUB";
  cohortStart:string; cohortEnd:string; observedThrough:string; customers:number;
  confirmedFeesMinor:string; confirmedRefundsMinor:string; netRevenueMinor:string;
  observedLtv:{numeratorMinor:string;denominator:number};
  attributableCostsMinor:string|null; contributionMinor:string|null;
}
export interface ObservedLtvCapability {
  scopeKey:string; generation:string; sessionToken:string; releaseId:string;
  cohortStart:string; cohortEnd:string; observedThrough:string; validUntilMs:number;
}
export type ObservedLtvResponse=ObservedLtvView|{status:"unavailable"};
const key=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v);
function object(v:unknown):Record<string,unknown>{
  if(!v||typeof v!=="object"||Array.isArray(v))throw new Error("invalid LTV object");
  return v as Record<string,unknown>;
}
function exact(v:Record<string,unknown>,keys:readonly string[]){
  if(Object.keys(v).length!==keys.length||keys.some(k=>!Object.prototype.hasOwnProperty.call(v,k)))
    throw new Error("unexpected LTV fields");
}
function date(v:unknown):v is string{
  if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const n=Date.parse(v+"T00:00:00.000Z");
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===v;
}
function closedMsk(through:string,now:number):boolean{
  if(!Number.isSafeInteger(now)||now<0||now>8640000000000000||!date(through))return false;
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Moscow",year:"numeric",month:"2-digit",day:"2-digit"})
    .formatToParts(new Date(now));
  const part=(type:string)=>parts.find(p=>p.type===type)?.value;
  return through<[part("year"),part("month"),part("day")].join("-");
}
export function ltvCapabilityValid(c:ObservedLtvCapability|null|undefined,token:string|null,now:number):boolean{
  return !!c&&key(c.scopeKey)&&key(c.generation)&&key(c.releaseId)&&!!token&&c.sessionToken===token&&
    date(c.cohortStart)&&date(c.cohortEnd)&&date(c.observedThrough)&&c.cohortStart<c.cohortEnd&&
    c.cohortEnd<=c.observedThrough&&Number.isSafeInteger(c.validUntilMs)&&c.validUntilMs>now&&closedMsk(c.observedThrough,now);
}
function minor(v:unknown,signed=false):string{
  if(typeof v!=="string"||!(signed?/^(?:0|-?[1-9][0-9]{0,24})$/:/^(?:0|[1-9][0-9]{0,24})$/).test(v))
    throw new Error("invalid LTV amount");
  return v;
}
export function decodeObservedLtv(value:unknown,expected:ObservedLtvCapability,now:number):ObservedLtvResponse{
  if(!ltvCapabilityValid(expected,expected.sessionToken,now))throw new Error("expired LTV capability");
  const v=object(value);
  if(v.status==="unavailable"){exact(v,["status"]);return {status:"unavailable"};}
  exact(v,["status","methodology","releaseId","currency","scopeKey","generation","cohortStart","cohortEnd","observedThrough",
    "customers","confirmedFeesMinor","confirmedRefundsMinor","netRevenueMinor","observedLtv",
    "attributableCostsMinor","contributionMinor"]);
  if(v.status!=="observed"||v.methodology!=="observed-ltv-v1"||v.currency!=="RUB"||
    v.scopeKey!==expected.scopeKey||v.generation!==expected.generation||
    v.releaseId!==expected.releaseId||v.cohortStart!==expected.cohortStart||
    v.cohortEnd!==expected.cohortEnd||v.observedThrough!==expected.observedThrough||
    typeof v.customers!=="number"||!Number.isSafeInteger(v.customers)||v.customers<5||v.customers>100000)
    throw new Error("wrong LTV release");
  const gross=minor(v.confirmedFeesMinor),refund=minor(v.confirmedRefundsMinor),net=minor(v.netRevenueMinor);
  const fraction=object(v.observedLtv);exact(fraction,["numeratorMinor","denominator"]);
  if(BigInt(gross)-BigInt(refund)!==BigInt(net)||fraction.numeratorMinor!==net||fraction.denominator!==v.customers)
    throw new Error("inconsistent LTV arithmetic");
  const costs=v.attributableCostsMinor===null?null:minor(v.attributableCostsMinor);
  const contribution=v.contributionMinor===null?null:minor(v.contributionMinor,true);
  if((costs===null)!==(contribution===null)||
    (costs!==null&&contribution!==null&&BigInt(net)-BigInt(costs)!==BigInt(contribution)))
    throw new Error("inconsistent contribution");
  return {status:"observed",methodology:"observed-ltv-v1",releaseId:expected.releaseId,currency:"RUB",
    cohortStart:expected.cohortStart,cohortEnd:expected.cohortEnd,observedThrough:expected.observedThrough,
    customers:v.customers,confirmedFeesMinor:gross,confirmedRefundsMinor:refund,netRevenueMinor:net,
    observedLtv:{numeratorMinor:net,denominator:v.customers},attributableCostsMinor:costs,contributionMinor:contribution};
}
export function formatLtvRub(value:string):string{
  const valid=minor(value,true),negative=valid.startsWith("-");
  const digits=(negative?valid.slice(1):valid).padStart(3,"0");
  const rubles=digits.slice(0,-2).replace(/\B(?=(\d{3})+(?!\d))/g,"\u00a0");
  return (negative?"−":"")+rubles+","+digits.slice(-2)+" ₽";
}
/** Half-up to a kopeck for display only. Preserve the exact rational DTO. */
export function formatObservedAverage(r:ObservedLtvView):string{
  const n=BigInt(r.observedLtv.numeratorMinor),d=BigInt(r.observedLtv.denominator),remainder=n%d;
  const rounded=n/d+(remainder*BigInt(2)>=d?BigInt(1):BigInt(0));
  return (remainder===BigInt(0)?"":"≈ ")+formatLtvRub(rounded.toString());
}
export function ltvResultApplicable(input:{requestGeneration:number;currentGeneration:number;
  requestToken:string|null;currentToken:string|null;foreground:boolean;online:boolean;
  startedMs:number;nowMs:number;deadlineMs:number}):boolean{
  return input.requestGeneration===input.currentGeneration&&!!input.requestToken&&
    input.requestToken===input.currentToken&&input.foreground&&input.online&&
    Number.isSafeInteger(input.startedMs)&&Number.isSafeInteger(input.nowMs)&&Number.isSafeInteger(input.deadlineMs)&&
    input.nowMs>=input.startedMs&&input.nowMs<input.deadlineMs;
}
