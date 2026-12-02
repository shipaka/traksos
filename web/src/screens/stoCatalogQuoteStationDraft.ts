import {isStoQuoteFresh,sameStoQuoteScope,validStoQuoteScope,type StoQuoteScope,type StoQuoteLine,type StoQuoteView} from './stoCatalogQuoteView.ts';

type Tax=Readonly<{kind:'included';unitTaxKopecks:number}|{kind:'unknown'|'not_applicable'}>;
export type StoStationCatalogItem=Readonly<{id:string;revision:string;name:string;unit:string;category:'work'|'parts';
  grossUnitKopecks:number;tax:Tax;active:boolean}>;
export type StoStationCatalog=Readonly<{scope:StoQuoteScope;centerId:string;revision:string;
  receivedAt:number;items:readonly StoStationCatalogItem[]}>;
export type StoStationQuoteBasis=Readonly<{scope:StoQuoteScope;value:StoQuoteView;receivedAt:number}>;
export type StoStationDraftRow=Readonly<{itemId:string;quantity:string}>;
export type StoStationPreview=Readonly<{lines:readonly StoQuoteLine[];work:number;parts:number;total:number;knownTax:number;taxComplete:boolean}>;
export type StoStationSubmitBody=Readonly<{centerId:string;version:number;catalogRevision:string;
  lines:readonly Readonly<{itemId:string;itemRevision:string;quantityMilli:number}>[];requestKey:string;reason?:string}>;
const text=(v:unknown,n=128):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=n;
const key=(v:unknown):v is string=>text(v)&&v.trim()===v;
const money=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const open=['arrived','diagnostics','in_work','waiting_part','agreeing','ready'];
function ensure(v:unknown):asserts v {if(!v)throw Error('Station quote unavailable or invalid');}
function integer(v:bigint){ensure(v>=0n&&v<=BigInt(Number.MAX_SAFE_INTEGER));return Number(v);}
function multiply(p:number,q:number){const n=BigInt(p)*BigInt(q);ensure(n%1000n===0n);return integer(n/1000n);}
export function parseStoStationQuantity(v:string){
  ensure(typeof v==='string'&&/^(0|[1-9][0-9]{0,6})([.,][0-9]{1,3})?$/.test(v));
  const [whole,fraction='']=v.split(/[.,]/);
  const n=Number(whole)*1000+Number(fraction.padEnd(3,'0'));
  ensure(n>=1&&n<=1000000000);return n;
}
export function validateStoStationCatalog(scope:StoQuoteScope,catalog:StoStationCatalog,now:number){
  ensure(validStoQuoteScope(scope)&&scope.side==='station'&&sameStoQuoteScope(scope,catalog.scope)&&
    catalog.centerId===scope.centerId&&key(catalog.revision)&&isStoQuoteFresh(catalog.receivedAt,now)&&
    Array.isArray(catalog.items)&&catalog.items.length<=10000);
  const ids=new Set<string>();
  for(const item of catalog.items){
    ensure(item&&key(item.id)&&!ids.has(item.id)&&key(item.revision)&&text(item.name,240)&&text(item.unit,240)&&
      ['work','parts'].includes(item.category)&&money(item.grossUnitKopecks)&&typeof item.active==='boolean');
    ensure(item.tax&&(item.tax.kind==='unknown'||item.tax.kind==='not_applicable'||
      (item.tax.kind==='included'&&money(item.tax.unitTaxKopecks)&&item.tax.unitTaxKopecks<=item.grossUnitKopecks)));
    ids.add(item.id);
  }
  return catalog.items.filter(i=>i.active);
}
export function previewStoStationQuote(scope:StoQuoteScope,catalog:StoStationCatalog,now:number,rows:readonly StoStationDraftRow[]):StoStationPreview{
  const items=new Map(validateStoStationCatalog(scope,catalog,now).map(i=>[i.id,i]));
  ensure(Array.isArray(rows)&&rows.length>0&&rows.length<=100);
  const seen=new Set<string>();let work=0n,parts=0n,tax=0n,complete=true;
  const lines=rows.map(row=>{
    ensure(row&&key(row.itemId)&&!seen.has(row.itemId));
    const i=items.get(row.itemId);ensure(i);seen.add(i.id);
    const quantityMilli=parseStoStationQuantity(row.quantity);
    const grossKopecks=multiply(i.grossUnitKopecks,quantityMilli);
    const taxKopecks=i.tax.kind==='unknown'?null:i.tax.kind==='included'?multiply(i.tax.unitTaxKopecks,quantityMilli):0;
    if(i.category==='work')work+=BigInt(grossKopecks);else parts+=BigInt(grossKopecks);
    if(taxKopecks===null)complete=false;else tax+=BigInt(taxKopecks);
    return Object.freeze({itemId:i.id,itemRevision:i.revision,name:i.name,unit:i.unit,category:i.category,
      quantityMilli,grossUnitKopecks:i.grossUnitKopecks,grossKopecks,taxKind:i.tax.kind,taxKopecks});
  });
  return Object.freeze({lines:Object.freeze(lines),work:integer(work),parts:integer(parts),total:integer(work+parts),
    knownTax:integer(tax),taxComplete:complete});
}
export function makeStoStationSubmission(scope:StoQuoteScope,basis:StoStationQuoteBasis,catalog:StoStationCatalog,
  now:number,rows:readonly StoStationDraftRow[],reason:string,confirmed:boolean,requestKey:string){
  ensure(sameStoQuoteScope(scope,basis.scope)&&isStoQuoteFresh(basis.receivedAt,now)&&
    basis.value.centerId===scope.centerId&&basis.value.bookingId===scope.bookingId&&open.includes(basis.value.bookingStatus)&&
    confirmed===true&&typeof reason==='string'&&reason.length<=500&&/^[A-Za-z0-9_-]{16,100}$/.test(requestKey));
  const version=basis.value.kind==='none'?1:basis.value.version+1;
  ensure(Number.isSafeInteger(version)&&version>=1);
  const preview=previewStoStationQuote(scope,catalog,now,rows);
  const body:StoStationSubmitBody=Object.freeze({centerId:scope.centerId,version,catalogRevision:catalog.revision,
    lines:Object.freeze(preview.lines.map(l=>Object.freeze({itemId:l.itemId,itemRevision:l.itemRevision,quantityMilli:l.quantityMilli}))),
    requestKey,...(reason.trim()?{reason:reason.trim()}:{})});
  return {body,preview};
}
type Pending=Readonly<{scope:StoQuoteScope;body:StoStationSubmitBody;preview:StoStationPreview;attempt:number;
  phase:'sending'|'uncertain'|'confirmed';fingerprint:string|null;confirmedAt:number|null}>;
const statuses=['sent','accepted','rejected','withdrawn','superseded'];
/** Keep in the parent cabinet, not in the mounted editor. */
export class StoStationQuoteCoordinator{
  private p:Pending|null=null;private serial=0;private listeners=new Set<()=>void>();
  snapshot=()=>this.p;
  subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};
  private set(p:Pending|null){this.p=p?Object.freeze(p):null;this.listeners.forEach(fn=>fn());}
  begin(scope:StoQuoteScope,basis:StoStationQuoteBasis,catalog:StoStationCatalog,now:number,
    rows:readonly StoStationDraftRow[],reason:string,confirmed:boolean,requestKey:string){
    ensure(!this.p);
    const {body,preview}=makeStoStationSubmission(scope,basis,catalog,now,rows,reason,confirmed,requestKey);
    const p:Pending={scope:Object.freeze({...scope}),body,preview,attempt:++this.serial,phase:'sending',fingerprint:null,confirmedAt:null};
    this.set(p);return p;
  }
  retry(scope:StoQuoteScope,confirmed:boolean){
    const p=this.p;ensure(p&&p.phase==='uncertain'&&sameStoQuoteScope(scope,p.scope)&&confirmed===true);
    const next:Pending={...p,attempt:++this.serial,phase:'sending'};this.set(next);return next;
  }
  uncertain(attempt:number){const p=this.p;if(p?.attempt===attempt&&p.phase==='sending')this.set({...p,phase:'uncertain'});}
  settle(attempt:number,ack:unknown,now:number){
    const p=this.p;if(!p||p.attempt!==attempt||p.phase!=='sending')return false;
    const a=ack as Record<string,unknown>|null;
    if(!a||a.centerId!==p.scope.centerId||a.bookingId!==p.scope.bookingId||a.version!==p.body.version||
      typeof a.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(a.fingerprint)||
      typeof a.status!=='string'||!statuses.includes(a.status)||!Number.isFinite(now)||now<0){
      this.uncertain(attempt);return false;
    }
    this.set({...p,phase:'confirmed',fingerprint:a.fingerprint,confirmedAt:now});return true;
  }
  reconcile(scope:StoQuoteScope,basis:StoStationQuoteBasis,now:number){
    const p=this.p,v=basis.value;
    if(!p||p.phase!=='confirmed'||p.confirmedAt===null||!sameStoQuoteScope(scope,p.scope)||
      !sameStoQuoteScope(scope,basis.scope)||basis.receivedAt<p.confirmedAt||!isStoQuoteFresh(basis.receivedAt,now)||
      v.kind!=='catalog'||v.centerId!==scope.centerId||v.bookingId!==scope.bookingId||v.version!==p.body.version||
      v.fingerprint!==p.fingerprint||v.catalogRevision!==p.body.catalogRevision||v.lines.length!==p.preview.lines.length||
      v.work!==p.preview.work||v.parts!==p.preview.parts||v.total!==p.preview.total||v.knownTax!==p.preview.knownTax||
      v.taxComplete!==p.preview.taxComplete||
      !v.lines.every((l,i)=>Object.keys(p.preview.lines[i]).every(k=>l[k as keyof StoQuoteLine]===p.preview.lines[i][k as keyof StoQuoteLine])))return false;
    this.set(null);return true;
  }
}
