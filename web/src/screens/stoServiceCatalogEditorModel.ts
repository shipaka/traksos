import {isStoQuoteFresh,validStoQuoteScope,type StoQuoteScope} from './stoCatalogQuoteView.ts';
import {validateStoStationCatalog,type StoStationCatalog,type StoStationCatalogItem} from './stoCatalogQuoteStationDraft.ts';

export type CatalogOwnerScope=Readonly<{actorId:string;centerId:string;sessionEpoch:string;authorityEpoch:string}>;
type Item=StoStationCatalogItem;
export type CatalogDraftItem=Omit<Item,'revision'>;
export type CatalogView=Readonly<{scope:CatalogOwnerScope;receivedAt:number;version:number;fingerprint:string|null;items:readonly Item[]}>;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const text=(v:unknown,n=240):v is string=>typeof v==='string'&&v.length>0&&v.length<=n&&v.trim()===v;
const money=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
function ensure(v:unknown):asserts v{if(!v)throw Error('Invalid catalog draft or scope');}
function record(v:unknown){ensure(v&&typeof v==='object'&&!Array.isArray(v));return v as Record<string,unknown>;}
export function sameCatalogOwner(a:CatalogOwnerScope,b:CatalogOwnerScope){
  return uuid(a.actorId)&&uuid(a.centerId)&&text(a.sessionEpoch,128)&&text(a.authorityEpoch,128)&&
    a.actorId===b.actorId&&a.centerId===b.centerId&&a.sessionEpoch===b.sessionEpoch&&a.authorityEpoch===b.authorityEpoch;
}
function decodeItem(raw:unknown):CatalogDraftItem{
  const i=record(raw),t=record(i.tax);
  ensure(uuid(i.id)&&text(i.name)&&text(i.unit)&&(i.category==='work'||i.category==='parts')&&money(i.grossUnitKopecks)&&typeof i.active==='boolean');
  let tax:Item['tax'];
  if(t.kind==='included'){
    ensure(money(t.unitTaxKopecks)&&t.unitTaxKopecks<=i.grossUnitKopecks);
    tax={kind:'included',unitTaxKopecks:t.unitTaxKopecks};
  }else{ensure(t.kind==='unknown'||t.kind==='not_applicable');tax={kind:t.kind};}
  return {id:i.id,name:i.name,unit:i.unit,category:i.category,grossUnitKopecks:i.grossUnitKopecks,tax,active:i.active};
}
const ordered=<T extends {id:string}>(items:readonly T[])=>[...items].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
function unique(items:readonly {id:string}[]){ensure(items.length<=1000&&new Set(items.map(i=>i.id)).size===items.length);}
function decimalRevision(v:unknown){
  ensure(typeof v==='string'&&/^[1-9][0-9]{0,15}$/.test(v)&&Number.isSafeInteger(Number(v)));
  return Number(v);
}
export function decodeCatalogView(raw:unknown,scope:CatalogOwnerScope,receivedAt:number):CatalogView{
  const r=record(raw);
  ensure(sameCatalogOwner(scope,scope)&&r.centerId===scope.centerId&&Number.isFinite(receivedAt)&&receivedAt>=0);
  const base={scope:{...scope},receivedAt};
  if(r.kind==='none')return {...base,version:0,fingerprint:null,items:[]};
  ensure(r.kind==='catalog'&&typeof r.fingerprint==='string'&&/^[a-f0-9]{64}$/.test(r.fingerprint)&&Array.isArray(r.items)&&r.items.length<=1000);
  const version=decimalRevision(r.revision);
  const items:Item[]=r.items.map(raw=>{
    const i=decodeItem(raw),rev=record(raw).revision;
    ensure(decimalRevision(rev)<=version&&typeof rev==='string');
    return {...i,revision:rev};
  });
  unique(items);
  return {...base,version,fingerprint:r.fingerprint,items:ordered(items)};
}
export function projectCatalogForQuote(view:CatalogView,scope:StoQuoteScope,now:number):StoStationCatalog{
  ensure(view.version>0&&validStoQuoteScope(scope)&&scope.side==='station'&&sameCatalogOwner(view.scope,scope));
  const result={scope:{...scope},centerId:scope.centerId,revision:String(view.version),receivedAt:view.receivedAt,items:view.items};
  validateStoStationCatalog(scope,result,now);
  return result;
}
export function parseCatalogRubles(raw:string){
  ensure(typeof raw==='string'&&/^(0|[1-9][0-9]{0,13})([.,][0-9]{1,2})?$/.test(raw));
  const [whole,fraction='']=raw.split(/[.,]/);
  const value=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
  ensure(value<=BigInt(Number.MAX_SAFE_INTEGER));
  return Number(value);
}
export function catalogDraft(view:CatalogView):CatalogDraftItem[]{return view.items.map(decodeItem);}
export function filterCatalogDraft(items:readonly CatalogDraftItem[],search:string,category:'all'|'work'|'parts',showArchived:boolean){
  const q=search.trim().toLocaleLowerCase('ru-RU');
  return items.filter(i=>(showArchived||i.active)&&(category==='all'||category===i.category)&&
    (!q||i.name.toLocaleLowerCase('ru-RU').includes(q)||i.unit.toLocaleLowerCase('ru-RU').includes(q)));
}
export function upsertCatalogDraft(items:readonly CatalogDraftItem[],raw:unknown):CatalogDraftItem[]{
  const next=decodeItem(raw),old=items.find(i=>i.id===next.id);
  ensure(!old||old.active);
  const updated=ordered([...items.filter(i=>i.id!==next.id),next]);unique(updated);return updated;
}
export function archiveCatalogDraft(items:readonly CatalogDraftItem[],id:string){
  ensure(items.some(i=>i.id===id&&i.active));
  return items.map(i=>i.id===id?{...i,active:false}:i);
}
export function makeCatalogReplace(scope:CatalogOwnerScope,view:CatalogView,now:number,raw:readonly CatalogDraftItem[],
  requestKey:string,confirmed:boolean){
  ensure(sameCatalogOwner(scope,view.scope)&&isStoQuoteFresh(view.receivedAt,now)&&
    Number.isSafeInteger(view.version)&&view.version>=0&&view.version<Number.MAX_SAFE_INTEGER&&
    confirmed===true&&/^[A-Za-z0-9_-]{16,100}$/.test(requestKey)&&Array.isArray(raw)&&raw.length<=1000);
  const items=ordered(raw.map(decodeItem));unique(items);
  const byId=new Map(items.map(i=>[i.id,i]));
  for(const old of view.items){
    const next=byId.get(old.id);
    ensure(next&&(old.active||JSON.stringify(decodeItem(old))===JSON.stringify(next)));
  }
  ensure(JSON.stringify(items)!==JSON.stringify(ordered(catalogDraft(view))));
  const body={expectedVersion:view.version,requestKey,items};
  ensure(new TextEncoder().encode(JSON.stringify(body)).length<=900000);
  return body;
}
