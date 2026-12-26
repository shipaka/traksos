import {createAutokontinentReader,validAutokontinentArticle} from './autokontinent.ts';

type Reader=Pick<ReturnType<typeof createAutokontinentReader>,'search'|'withCrosses'>;
type Part={partId:string;article:string;brand:string;name:string;cost:number};
export type Original={id:string;article:string;brand:string;category:string;price:number;active:boolean;inStock:boolean};
export type Quote={article:string;brand:string;name:string;price:number;category:string;original:boolean;
  oeArticle:string;oeBrand:string;productId:string|null};
const clean=(s:string)=>s.toUpperCase().replace(/[ ._/-]/g,'');
const key=(brand:string,article:string)=>JSON.stringify([brand.toUpperCase().trim().replace(/\s+/g,' '),clean(article)]);
// The supplier cache is independent of our catalog sections; a local SKU and
// its retail price are not. Never attach a part from another category.
const categoryKey=(category:string,brand:string,article:string)=>JSON.stringify([category,key(brand,article)]);
export const retail=(cost:number)=>Math.floor((cost*120+50)/100);

// Keep only raw responses in the server cache. Rebuild public cards for the
// current authorised selection on every request. Never send VIN or garage IDs.
export function createOriginalLookup(reader:Reader,now=Date.now){
  const cache=new Map<string,{until:number;value:Promise<Part[]>}>();
  const waiters:Array<()=>void>=[];
  let active=0;
  async function fetchOne(p:Original){
    const wanted=key(p.brand,p.article);
    const matches=(await reader.search(p.article)).filter(x=>x.brand&&key(x.brand,x.article)===wanted);
    if(matches.length!==1)return [];
    const id=matches[0].partId;
    return (await reader.withCrosses(id)).filter(x=>(x.partId===id)===(key(x.brand,x.article)===wanted));
  }
  function lookup(p:Original){
    const k=key(p.brand,p.article);
    const old=cache.get(k);
    if(old&&old.until>now())return old.value;
    for(const [id,v] of cache)if(v.until<=now())cache.delete(id);
    if(waiters.length>=48||cache.size>=1024)throw new Error('busy');
    const entry={until:Infinity,value:Promise.resolve<Part[]>([])};
    entry.value=new Promise<Part[]>((resolve,reject)=>{
      const start=()=>{
        active++;
        void fetchOne(p).then(rows=>{
          entry.until=now()+(rows.length?180000:30000);
          resolve(rows);
        },e=>{cache.delete(k);reject(e);}).finally(()=>{active--;waiters.shift()?.();});
      };
      if(active<3)start();else waiters.push(start);
    });
    cache.set(k,entry);
    return entry.value;
  }
  return async(input:Original[],known?:(articles:string[])=>Promise<Original[]>)=>{
    const selected=input.slice(0,24).filter(p=>p.article&&p.brand&&validAutokontinentArticle(p.article)
      && !/^[A-HJ-NPR-Z0-9]{17}$/i.test(clean(p.article)));
    const local=new Map<string,Original|null>();
    const remember=(p:Original)=>{
      const id=categoryKey(p.category,p.brand,p.article),previous=local.get(id);
      // Multiple active local SKUs with identical identity are not an exact
      // purchasable match. Keep the supplier quote as a reference instead.
      if(!local.has(id)||(previous&&previous.id===p.id))local.set(id,p);
      else local.set(id,null);
    };
    for(const p of selected)if(p.active)remember(p);
    const result=new Map<string,Quote>();
    const replies=await Promise.allSettled(selected.map(async p=>lookup(p)));
    if(known){
      const ids=new Set<string>();
      for(const r of replies)if(r.status==='fulfilled')for(const x of r.value)ids.add(clean(x.article));
      if(ids.size)for(const p of await known([...ids])){
        if(p.brand&&p.article&&p.active)remember(p);
      }
    }
    replies.forEach((reply,i)=>{
      if(reply.status!=='fulfilled')return;
      const oe=selected[i];
      for(const row of reply.value){
        const id=categoryKey(oe.category,row.brand,row.article),product=local.get(id);
        if(product?.inStock&&product.price>0&&selected.some(p=>p.id===product.id))continue;
        const original=id===categoryKey(oe.category,oe.brand,oe.article);
        const price=product&&product.price>0?product.price:retail(row.cost);
        if(!Number.isSafeInteger(price)||price<row.cost||price<=0)continue;
        const old=result.get(id);
        if(old&&(old.original&&!original||old.original===original&&old.price<=price))continue;
        result.set(id,{brand:row.brand,article:row.article,name:row.name,price,category:oe.category,
          original,oeArticle:oe.article,oeBrand:oe.brand,productId:product&&product.price===price?product.id:null});
      }
    });
    return {quotes:[...result.values()].sort((a,b)=>Number(b.original)-Number(a.original)||a.price-b.price),
      failed:replies.some(r=>r.status==='rejected')};
  };
}

export const originalLookup=process.env.TRAKSOS_SHOP_LIVE_OFFERS==='1'&&process.env.AUTOKONTINENT_AUTH_FILE
  ?createOriginalLookup(createAutokontinentReader(process.env.AUTOKONTINENT_AUTH_FILE)):null;
