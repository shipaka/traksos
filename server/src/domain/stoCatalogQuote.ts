import {createHash} from 'node:crypto';
import {repairTotals, type RepairAmounts} from './stoRepairRevision.ts';

type Category = 'work' | 'parts';
type Tax = Readonly<{kind:'included'; unitTaxKopecks:number} | {kind:'not_applicable'} | {kind:'unknown'}>;
export type CatalogQuoteItem = Readonly<{
  id:string; revision:string; name:string; unit:string; category:Category;
  grossUnitKopecks:number; tax:Tax; active:boolean;
}>;
export type CatalogQuoteSnapshot = Readonly<{
  centerId:string; revision:string; items:readonly CatalogQuoteItem[];
}>;
export type QuoteRequest = Readonly<{
  centerId:string; bookingId:string; version:number; catalogRevision:string;
  lines:readonly {itemId:string; itemRevision:string; quantityMilli:number}[];
}>;
const id = (v:string) => typeof v==='string' && v.length>0 && v.length<=128 && v.trim()===v;
const label = (v:string) => typeof v==='string' && v.trim().length>0 && v.length<=240;
const money = (n:number) => Number.isSafeInteger(n) && n>=0;
function integer(n:bigint):number {
  if(n<0n || n>BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Quote amount out of range');
  return Number(n);
}
function multiply(price:number, quantityMilli:number):number {
  const product=BigInt(price)*BigInt(quantityMilli);
  if(product%1000n!==0n) throw new RangeError('Fractional kopeck; authoritative rounding required');
  return integer(product/1000n);
}
function digest(value:unknown):string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

/** Internal projection only. The caller must supply a server-authorized,
 * current station-owned catalog snapshot; no client-supplied prices are trusted.
 * Gross prices must already include all applicable taxes. Unknown tax breakdown
 * is not a zero tax assertion. No fee, invoice or payment is calculated here.
 */
export function buildStoCatalogQuote(snapshot:CatalogQuoteSnapshot, request:QuoteRequest) {
  if(!id(snapshot.centerId)||!id(snapshot.revision)||request.centerId!==snapshot.centerId||
    request.catalogRevision!==snapshot.revision||!id(request.bookingId)||
    !Number.isSafeInteger(request.version)||request.version<1)
    throw new RangeError('Invalid or stale quote scope');
  if(!Array.isArray(request.lines)||request.lines.length<1||request.lines.length>100||
    !Array.isArray(snapshot.items)||snapshot.items.length>10000)
    throw new RangeError('Quote line limit');
  const catalog=new Map<string,CatalogQuoteItem>();
  for(const item of snapshot.items){
    if(!id(item.id)||catalog.has(item.id)) throw new RangeError('Ambiguous catalog item');
    catalog.set(item.id,item);
  }
  const seen=new Set<string>();
  const lines=request.lines.map(line=>{
    if(!id(line.itemId)||!id(line.itemRevision)||seen.has(line.itemId)||
      !Number.isSafeInteger(line.quantityMilli)||line.quantityMilli<1||line.quantityMilli>1000000000)
      throw new RangeError('Invalid or duplicate quote line');
    seen.add(line.itemId);
    const item=catalog.get(line.itemId);
    if(!item||item.active!==true||item.revision!==line.itemRevision)
      throw new RangeError('Unavailable or stale catalog item');
    if(!label(item.name)||!label(item.unit)||!['work','parts'].includes(item.category)||
      !money(item.grossUnitKopecks))
      throw new RangeError('Invalid catalog price or description');
    const grossKopecks=multiply(item.grossUnitKopecks,line.quantityMilli);
    let taxKopecks:number|null;
    switch(item.tax?.kind){
      case 'included':
        if(!money(item.tax.unitTaxKopecks)||item.tax.unitTaxKopecks>item.grossUnitKopecks)
          throw new RangeError('Invalid included tax');
        taxKopecks=multiply(item.tax.unitTaxKopecks,line.quantityMilli); break;
      case 'not_applicable': taxKopecks=0; break;
      case 'unknown': taxKopecks=null; break;
      default: throw new RangeError('Missing tax evidence');
    }
    return {
      itemId:item.id,itemRevision:item.revision,name:item.name,unit:item.unit,category:item.category,
      quantityMilli:line.quantityMilli,grossUnitKopecks:item.grossUnitKopecks,grossKopecks,
      taxKind:item.tax.kind,taxKopecks,
    };
  });
  const sum=(category:Category)=>integer(lines.filter(l=>l.category===category)
    .reduce((acc,l)=>acc+BigInt(l.grossKopecks),0n));
  const amounts:RepairAmounts={work:sum('work'),parts:sum('parts'),workDiscount:0,partsDiscount:0};
  const totals=repairTotals(amounts);
  const knownTaxKopecks=integer(lines.reduce((acc,l)=>acc+BigInt(l.taxKopecks??0),0n));
  const quote={
    methodology:'sto-catalog-quote-v1' as const,kind:'preliminary' as const,
    centerId:snapshot.centerId,bookingId:request.bookingId,version:request.version,
    catalogRevision:snapshot.revision,lines,amounts,totals,
    tax:{knownIncludedKopecks:knownTaxKopecks,complete:lines.every(l=>l.taxKopecks!==null)},
  };
  return {...quote,fingerprint:digest(quote)};
}
export type StoCatalogQuote=ReturnType<typeof buildStoCatalogQuote>;
/** A matching fingerprint is necessary but never sufficient authorization.
 * Read the exact current sent quote under the booking transaction lock.
 */
export function matchesStoCatalogConsent(current:StoCatalogQuote, consent:Readonly<{
  centerId:string; bookingId:string; version:number; fingerprint:string;
}>):boolean {
  const {fingerprint,...payload}=current;
  return fingerprint===digest(payload)&&consent.centerId===current.centerId&&
    consent.bookingId===current.bookingId&&consent.version===current.version&&
    consent.fingerprint===fingerprint;
}
