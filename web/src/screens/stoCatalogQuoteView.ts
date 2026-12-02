export type StoQuoteScope=Readonly<{actorId:string;centerId:string;bookingId:string;
  side:'station'|'customer';sessionEpoch:string;authorityEpoch:string}>;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const label=(v:unknown,max=240):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const key=(v:unknown):v is string=>label(v,128)&&v.trim()===v;
const money=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const positive=(v:unknown):v is number=>money(v)&&v>0;
const statuses=['sent','accepted','rejected','withdrawn','superseded'] as const;
type Status=typeof statuses[number];
const status=(v:unknown):v is Status=>statuses.some(s=>s===v);
const open=['arrived','diagnostics','in_work','waiting_part','agreeing','ready'];
function record(v:unknown):Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid quote object');
  return v as Record<string,unknown>;
}
function requireValue(ok:unknown):asserts ok {if(!ok)throw Error('Invalid quote snapshot');}
export function validStoQuoteScope(s:StoQuoteScope){
  return uuid(s.actorId)&&uuid(s.centerId)&&uuid(s.bookingId)&&
    (s.side==='station'||s.side==='customer')&&key(s.sessionEpoch)&&key(s.authorityEpoch);
}
export function sameStoQuoteScope(a:StoQuoteScope,b:StoQuoteScope){
  return validStoQuoteScope(a)&&validStoQuoteScope(b)&&a.actorId===b.actorId&&a.centerId===b.centerId&&
    a.bookingId===b.bookingId&&a.side===b.side&&a.sessionEpoch===b.sessionEpoch&&a.authorityEpoch===b.authorityEpoch;
}
export const STO_QUOTE_MAX_AGE_MS=30000;
export function isStoQuoteFresh(received:number,now:number){
  return Number.isFinite(received)&&Number.isFinite(now)&&received>=0&&now>=received&&now-received<STO_QUOTE_MAX_AGE_MS;
}
export type StoQuoteLine=Readonly<{itemId:string;itemRevision:string;name:string;unit:string;category:'work'|'parts';
  quantityMilli:number;grossUnitKopecks:number;grossKopecks:number;
  taxKind:'included'|'not_applicable'|'unknown';taxKopecks:number|null}>;
type Base={centerId:string;bookingId:string;bookingStatus:string};
export type StoQuoteView=Readonly<(Base&{kind:'none'})|(Base&{kind:'legacy';version:number;status:Status})|
  (Base&{kind:'catalog';status:Status;decisionAvailable:boolean;version:number;fingerprint:string;
    catalogRevision:string;lines:readonly StoQuoteLine[];work:number;parts:number;total:number;
    knownTax:number;taxComplete:boolean})>;
export function decodeStoQuoteView(input:unknown,scope:StoQuoteScope):StoQuoteView{
  const r=record(input);
  requireValue(validStoQuoteScope(scope)&&r.centerId===scope.centerId&&r.bookingId===scope.bookingId&&key(r.bookingStatus));
  const base={centerId:scope.centerId,bookingId:scope.bookingId,bookingStatus:r.bookingStatus};
  if(r.kind==='none')return {...base,kind:'none'};
  requireValue(status(r.status));
  if(r.kind==='legacy'){
    requireValue(positive(r.version));
    return {...base,kind:'legacy',version:r.version,status:r.status};
  }
  requireValue(r.kind==='catalog'&&typeof r.decisionAvailable==='boolean');
  const q=record(r.quote);
  requireValue(q.kind==='preliminary'&&q.methodology==='sto-catalog-quote-v1'&&
    q.centerId===scope.centerId&&q.bookingId===scope.bookingId&&positive(q.version)&&key(q.catalogRevision)&&
    typeof q.fingerprint==='string'&&/^[a-f0-9]{64}$/.test(q.fingerprint)&&
    Array.isArray(q.lines)&&q.lines.length>0&&q.lines.length<=100);
  const seen=new Set<string>();let work=0n,parts=0n,tax=0n,complete=true;
  const lines:StoQuoteLine[]=q.lines.map(raw=>{
    const l=record(raw);
    requireValue(key(l.itemId)&&!seen.has(l.itemId)&&key(l.itemRevision)&&label(l.name)&&label(l.unit)&&
      (l.category==='work'||l.category==='parts')&&positive(l.quantityMilli)&&l.quantityMilli<=1000000000&&
      money(l.grossUnitKopecks)&&money(l.grossKopecks)&&
      BigInt(l.grossUnitKopecks)*BigInt(l.quantityMilli)===BigInt(l.grossKopecks)*1000n);
    requireValue((l.taxKind==='included'&&money(l.taxKopecks)&&l.taxKopecks<=l.grossKopecks)||
      (l.taxKind==='unknown'&&l.taxKopecks===null)||(l.taxKind==='not_applicable'&&l.taxKopecks===0));
    // Explicit narrowing for the view; unknown is never displayed as zero.
    const line:StoQuoteLine={itemId:l.itemId,itemRevision:l.itemRevision,name:l.name,unit:l.unit,category:l.category,
      quantityMilli:l.quantityMilli,grossUnitKopecks:l.grossUnitKopecks,grossKopecks:l.grossKopecks,
      taxKind:l.taxKind as StoQuoteLine['taxKind'],taxKopecks:l.taxKopecks as number|null};
    seen.add(line.itemId);if(line.category==='work')work+=BigInt(line.grossKopecks);else parts+=BigInt(line.grossKopecks);
    if(line.taxKopecks===null)complete=false;else tax+=BigInt(line.taxKopecks);
    return line;
  });
  const a=record(q.amounts),t=record(q.totals),taxSummary=record(q.tax);
  requireValue(money(a.work)&&money(a.parts)&&a.workDiscount===0&&a.partsDiscount===0&&
    BigInt(a.work)===work&&BigInt(a.parts)===parts&&t.work===a.work&&t.parts===a.parts&&
    money(t.total)&&BigInt(t.total)===work+parts&&money(taxSummary.knownIncludedKopecks)&&
    BigInt(taxSummary.knownIncludedKopecks)===tax&&taxSummary.complete===complete);
  requireValue(!r.decisionAvailable||(scope.side==='customer'&&r.status==='sent'&&open.includes(base.bookingStatus)));
  return {...base,kind:'catalog',status:r.status,decisionAvailable:r.decisionAvailable,version:q.version,
    fingerprint:q.fingerprint,catalogRevision:q.catalogRevision,lines,work:a.work,parts:a.parts,total:t.total,
    knownTax:taxSummary.knownIncludedKopecks,taxComplete:complete};
}
export function formatStoQuoteMoney(n:number){
  requireValue(money(n));
  const k=BigInt(n);
  return (k/100n).toLocaleString('ru-RU')+','+String(k%100n).padStart(2,'0')+' ₽';
}
export function formatStoQuoteQuantity(n:number){
  requireValue(positive(n));
  const k=BigInt(n),fraction=String(k%1000n).padStart(3,'0').replace(/0+$/,'');
  return String(k/1000n)+(fraction?','+fraction:'');
}
