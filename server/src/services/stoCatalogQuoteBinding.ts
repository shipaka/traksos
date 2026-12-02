import type {Queryable} from '../db/index.ts';
import {buildStoCatalogQuote,matchesStoCatalogConsent,type CatalogQuoteSnapshot,type QuoteRequest,type StoCatalogQuote} from '../domain/stoCatalogQuote.ts';
import {repairTotals,type RepairRevision} from '../domain/stoRepairRevision.ts';

const maxBytes=256*1024;
const hex=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const keys=['work','parts','workDiscount','partsDiscount'] as const;
const totalsKeys=['work','parts','total'] as const;
type Binding=Readonly<{payload:string;fingerprint:string}>;
export type StoredCatalogQuote=Readonly<{kind:'legacy'}|{kind:'catalog';quote:StoCatalogQuote;fingerprint:string}>;

function checkQuote(quote:StoCatalogQuote, fingerprint:string, centerId:string, revision:RepairRevision){
  const totals=repairTotals(revision.amounts);
  if(!hex(fingerprint)||quote.kind!=='preliminary'||quote.methodology!=='sto-catalog-quote-v1'||
    !matchesStoCatalogConsent(quote,{centerId,bookingId:revision.orderId,version:revision.version,fingerprint})||
    !keys.every(key=>quote.amounts[key]===revision.amounts[key])||
    !totalsKeys.every(key=>quote.totals[key]===totals[key]))
    throw new Error('Invalid catalog quote binding');
}

/** Prepare columns for the canonical revision INSERT, never a later UPDATE.
 * Snapshot and revision are server-generated under the booking/catalog locks.
 * Existing revision service must insert all columns atomically. */
export function prepareCatalogQuoteBinding(snapshot:CatalogQuoteSnapshot,request:QuoteRequest,revision:RepairRevision):Binding {
  const quote=buildStoCatalogQuote(snapshot,request);
  if(revision.status!=='sent')throw new Error('Catalog quote requires sent revision');
  checkQuote(quote,quote.fingerprint,snapshot.centerId,revision);
  const payload=JSON.stringify(quote);
  if(Buffer.byteLength(payload,'utf8')>maxBytes)throw new Error('Catalog quote too large');
  return {payload,fingerprint:quote.fingerprint};
}

export function decodeCatalogQuoteBinding(
  payload:unknown,fingerprint:unknown,centerId:string,revision:RepairRevision,
):StoredCatalogQuote {
  if(payload===null&&fingerprint===null)return {kind:'legacy'};
  if(typeof payload!=='string'||!hex(fingerprint)||Buffer.byteLength(payload,'utf8')>maxBytes)
    throw new Error('Invalid catalog quote binding');
  try{
    const quote=JSON.parse(payload) as StoCatalogQuote;
    // The v1 digest uses JSON.stringify order. Do not normalize via jsonb.
    if(JSON.stringify(quote)!==payload)throw new Error('Noncanonical payload');
    checkQuote(quote,fingerprint,centerId,revision);
    return {kind:'catalog',quote,fingerprint};
  }catch{
    throw new Error('Invalid catalog quote binding');
  }
}

/** Internal read only, requires existing locked/authorized booking and exact
 * canonical revision loaded in the same transaction. Unknown/missing row,
 * unavailable schema or malformed binding is an error, never a legacy result. */
export async function readCatalogQuoteBinding(
  q:Queryable,centerId:string,revision:RepairRevision,
):Promise<StoredCatalogQuote>{
  const row=await q.one<{center_id:string;booking_id:string;version:string;catalog_quote_payload:string|null;catalog_quote_fingerprint:string|null}>(
    `select b.center_id::text,r.booking_id::text,r.version::text,r.catalog_quote_payload,r.catalog_quote_fingerprint
       from sto_repair_revisions r join service_bookings b on b.id=r.booking_id
       where r.booking_id=$1 and r.version=$2 and b.center_id=$3`,
    [revision.orderId,revision.version,centerId]);
  if(!row||row.center_id!==centerId||row.booking_id!==revision.orderId||row.version!==String(revision.version))
    throw new Error('Missing catalog quote revision');
  return decodeCatalogQuoteBinding(row.catalog_quote_payload,row.catalog_quote_fingerprint,centerId,revision);
}
