// Pure client-side view contract for F/G. No order creation or network calls.
export type SpecialtyOption=Readonly<{id:string;name:string}>;
export type QuoteContext=Readonly<{actorId:string;sessionMarker:string;generation:string;vehicleId:string|null;specialty:string}>;
export type QuoteView=Readonly<{quoteId:string;vehicleId:string|null;specialty:string;tariffRevision:string;total:number;issuedAt:number;expiresAt:number}>;
export type QuoteLease=Readonly<{quote:QuoteView;context:QuoteContext;wallStarted:number;wallReceived:number;monoReceived:number;monoDeadline:number}>;
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const specialty=(x:unknown):x is string=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,63}$/.test(x);
const wall=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const mono=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(b:Record<string,unknown>,keys:string[])=>Object.keys(b).length===keys.length&&keys.every(k=>Object.hasOwn(b,k));
export function validSpecialties(v:unknown):v is readonly SpecialtyOption[]{
  if(!Array.isArray(v)||v.length<1||v.length>100)return false;
  const ids=new Set<string>();
  for(const item of v){
    if(!record(item)||!exact(item,['id','name'])||!specialty(item.id)||typeof item.name!=='string'||
       !item.name.trim()||item.name.length>100||ids.has(item.id))return false;
    ids.add(item.id);
  }
  return true;
}
export function sameQuoteContext(a:QuoteContext|null,b:QuoteContext):boolean{
  return !!a&&a.actorId===b.actorId&&a.sessionMarker===b.sessionMarker&&a.generation===b.generation&&
    a.vehicleId===b.vehicleId&&a.specialty===b.specialty;
}
function validContext(c:QuoteContext):boolean{
  return uuid(c.actorId)&&typeof c.sessionMarker==='string'&&!!c.sessionMarker&&
    typeof c.generation==='string'&&!!c.generation&&(c.vehicleId===null||uuid(c.vehicleId))&&specialty(c.specialty);
}
export function decodeQuoteView(raw:unknown,context:QuoteContext):QuoteView|null{
  if(!validContext(context)||!record(raw)||!exact(raw,['kind','quoteId','vehicleId','specialty','tariffRevision','total','issuedAt','expiresAt'])||
     raw.kind!=='quote'||!uuid(raw.quoteId)||raw.vehicleId!==context.vehicleId||raw.specialty!==context.specialty||
     typeof raw.tariffRevision!=='string'||!raw.tariffRevision.trim()||raw.tariffRevision.length>128||
     typeof raw.total!=='number'||!Number.isInteger(raw.total)||raw.total<=0||raw.total>2147483647||
     !wall(raw.issuedAt)||!wall(raw.expiresAt)||raw.expiresAt<=raw.issuedAt||raw.expiresAt-raw.issuedAt>300000)return null;
  return Object.freeze({quoteId:raw.quoteId,vehicleId:context.vehicleId,specialty:context.specialty,
    tariffRevision:raw.tariffRevision,total:raw.total,issuedAt:raw.issuedAt,expiresAt:raw.expiresAt});
}
/** Conservative presentation only; server expiry remains authoritative.
 * maxClockSkewMs is a trusted parent policy, never a response-derived value. */
export function leaseQuote(raw:unknown,context:QuoteContext,started:number,received:number,monoStart:number,monoEnd:number,maxClockSkewMs:number):QuoteLease|null{
  const quote=decodeQuoteView(raw,context);
  if(!quote||!wall(started)||!wall(received)||received<started||!mono(monoStart)||!mono(monoEnd)||monoEnd<monoStart||
     !wall(maxClockSkewMs)||maxClockSkewMs>30000||quote.issuedAt<started-maxClockSkewMs||quote.issuedAt>received+maxClockSkewMs)return null;
  const remaining=Math.floor(Math.min(quote.expiresAt-received-maxClockSkewMs,
    quote.expiresAt-quote.issuedAt-(monoEnd-monoStart),300000));
  if(remaining<=0||!Number.isFinite(monoEnd+remaining))return null;
  return Object.freeze({quote,context:Object.freeze({...context}),wallStarted:started,wallReceived:received,
    monoReceived:monoEnd,monoDeadline:monoEnd+remaining});
}
export function visibleQuote(lease:QuoteLease|null,current:QuoteContext|null,now:number,monotonic:number,skewMs:number):QuoteView|null{
  if(!lease||!sameQuoteContext(current,lease.context)||!wall(now)||now<lease.wallReceived||
     !mono(monotonic)||monotonic<lease.monoReceived||monotonic>=lease.monoDeadline||
     !wall(skewMs)||skewMs>30000||now+skewMs>=lease.quote.expiresAt)return null;
  return lease.quote;
}
export function formatConsultQuote(total:number):string{
  return (total/100).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})+' ₽';
}
