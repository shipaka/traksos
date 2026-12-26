import type {Queryable} from '../db/index.ts';
import {createAutokontinentReader,type AutokontinentReader} from './autokontinent.ts';

type Stock='available'|'unavailable'|'unknown';
type Mapping={id:string;article:string;brand:string;price:number;version:string};
const normalize=(text:string)=>text.toUpperCase().replace(/[ ._/-]/g,'');
const brandKey=(text:string)=>text.toUpperCase().trim().replace(/\s+/g,' ');

// One shared, bounded queue per process. Only explicitly verified supplier
// references are sent out. Never send a user's search text, vehicle or VIN.
export function createShopOffers(reader:AutokontinentReader,clock=Date.now){
  const cache=new Map<string,{until:number;value:Promise<Stock>}>();
  const waiting:Array<()=>void>=[];
  let active=0;
  type Source={status:'unavailable'|'unknown'}|{offers:Awaited<ReturnType<AutokontinentReader['offers']>>};
  const pendingSource=new Map<string,Promise<Source>>();
  async function fetchSource(m:Mapping):Promise<Source>{
    const rows=await reader.search(m.article);
    const matches=rows.filter(p=>p.brand&&brandKey(p.brand)===brandKey(m.brand)&&normalize(p.article)===normalize(m.article));
    if(!matches.length)return {status:'unavailable'};
    if(matches.length!==1)return {status:'unknown'};
    return {offers:await reader.offers(matches[0].partId)};
  }
  function source(m:Mapping):Promise<Source>{
    // Share only pending exact supplier requests, never across mapping versions.
    // Local products keep separate status caches and retail price checks.
    const key=JSON.stringify([m.version,m.article,m.brand]);
    const old=pendingSource.get(key);
    if(old)return old;
    const pending=fetchSource(m).finally(()=>pendingSource.delete(key));
    pendingSource.set(key,pending);
    return pending;
  }
  async function load(m:Mapping):Promise<Stock>{
    const result=await source(m);
    if('status' in result)return result.status;
    const offers=result.offers;
    // The local retail price remains authoritative. Never expose costs,
    // foreign currency or unverified quantity/packaging to the customer.
    if(!offers.length)return 'unavailable';
    let allZero=true;
    for(const o of offers){
      if(o.quantity!=='0')allZero=false;
      if(!o.currency||!['RUB','RUR','РУБ','РУБ.','₽'].includes(o.currency.toUpperCase())||
        o.packageSize!=='1'||!o.quantity||!/^\d+$/.test(o.quantity)||Number(o.quantity)<1)continue;
      const cost=Math.round(Number(o.supplierPrice)*100);
      if(Number.isSafeInteger(cost)&&cost>0&&cost<=m.price)return 'available';
    }
    return allZero?'unavailable':'unknown';
  }
  function lookup(m:Mapping):Promise<Stock>{
    const key=JSON.stringify([m.id,m.version,m.article,m.brand,m.price]);
    const old=cache.get(key);
    if(old&&old.until>clock())return old.value;
    for(const [k,item] of cache)if(item.until<=clock())cache.delete(k);
    if(waiting.length>=48||cache.size>=4096)return Promise.resolve('unknown');
    const entry={until:Infinity,value:Promise.resolve<Stock>('unknown')};
    entry.value=new Promise<Stock>(resolve=>{
      const start=()=>{
        active++;
        // A temporary supplier outage is still unknown, not unavailable. Retain the
        // short unknown TTL to avoid fanning out repeated page refreshes.
        void load(m).catch(()=> 'unknown' as const).then(result=>{
          entry.until=clock()+(result==='unknown'?15000:180000);
          active--;resolve(result);waiting.shift()?.();
        });
      };
      if(active<3)start();else waiting.push(start);
    });
    cache.set(key,entry);
    return entry.value;
  }
  return async(q:Queryable,ids:string[])=>{
    if(!ids.length)return [];
    const maps=await q.query<Mapping>(`select p.id,p.price,r.supplier_article article,r.supplier_brand brand,r.updated_at::text version
      from shop_products p join shop_supplier_refs r on r.product_id=p.id
      where p.active and r.verified and p.category<>'traksos' and p.id=any($1::uuid[])
        and nullif(btrim(r.supplier_brand),'') is not null and nullif(btrim(r.supplier_article),'') is not null`,[ids.slice(0,24)]);
    return Promise.all(maps.map(async m=>({id:m.id,stock:await lookup(m)})));
  };
}
export const shopOffers=process.env.TRAKSOS_SHOP_LIVE_OFFERS==='1'&&process.env.AUTOKONTINENT_AUTH_FILE
  ? createShopOffers(createAutokontinentReader(process.env.AUTOKONTINENT_AUTH_FILE)):null;
