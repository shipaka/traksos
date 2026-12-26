import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';

const aliases:Record<string,string>={
  'ВОЛЬВО':'VOLVO','ВОЛВО':'VOLVO','СКАНИЯ':'SCANIA','СКАНИА':'SCANIA','МАН':'MAN',
  'МЕРСЕДЕС':'MERCEDES-BENZ','МЕРСЕДЕС-БЕНЦ':'MERCEDES-BENZ','MERCEDES':'MERCEDES-BENZ',
  'ДАФ':'DAF','РЕНО':'RENAULT','ИВЕКО':'IVECO','КАМАЗ':'KAMAZ','ФОРД':'FORD',
  'ИСУЗУ':'ISUZU','ХИНО':'HINO','ФИАТ':'FIAT','ФОЛЬКСВАГЕН':'VOLKSWAGEN'
};
export function makeKey(value:string){
  const k=value.trim().toUpperCase().replace(/^(MERCEDES|МЕРСЕДЕС)\s+(BENZ|БЕНЦ)$/u,'$1-$2');
  return Object.hasOwn(aliases,k)?aliases[k]:k;
}
// Retain punctuation and numeric boundaries: FH12 != FH16, 19.293 != 19293.
export function seriesKey(value:string){
  return value.trim().toUpperCase().replace(/\s+/gu,' ').replace(/([A-ZА-Я])(?=\d)/gu,'$1 ');
}

// Keep the full label for restrictions. Only expose complete designations,
// never expand a slash, range or omitted prefix such as "FT163, 164".
export function seriesLabels(brand:string,series:string){
  const label=seriesKey(series);
  const labels=[label];
  if(brand==='SCANIA'&&['4 (94-164)','4-SERIES','4 SERIE','4-SERIE','4 - SERIE'].includes(label))
    labels.push('4','4 СЕРИЯ');
  if(series.includes(',')){
    for(const token of series.toUpperCase().split(',').map(s=>s.trim())){
      if(/^[A-Z]{1,6}\d{1,6}[A-Z]{0,4}(?:\.\d+)?(?: \(4X4\))?$/.test(token)||
         (brand==='IHC'&&/^\d{4} S SERIES$/.test(token)))labels.push(seriesKey(token));
    }
  }
  return [...new Set(labels)];
}

type Triple=[string,string,string];
type Catalog={index:string;groups:[string,string,Triple[]][]};
let catalog:Map<string,Map<string,Set<string>>>|undefined;
function load(){
  if(catalog)return catalog;
  const dir=new URL('../shop-data/',import.meta.url);
  const bytes=readFileSync(new URL('models.json.gz',dir));
  const data:Catalog=JSON.parse(gunzipSync(bytes,{maxOutputLength:16_000_000}).toString());
  const map=new Map<string,Map<string,Set<string>>>();
  if(data.index!==JSON.parse(readFileSync(new URL('manifest.json',dir),'utf8')).index.sha)
    throw Error('rebuild model index for this catalog');
  for(const [make,series,rows] of data.groups){
    const brand=makeKey(make);
    if(!map.has(brand))map.set(brand,new Map());
    const models=map.get(brand)!;
    for(const k of seriesLabels(brand,series)){
      if(!models.has(k))models.set(k,new Set());
      const set=models.get(k)!;
      for(const row of rows)set.add(JSON.stringify(row));
    }
  }
  catalog=map;
  return map;
}

// Require an explicit manufacturer followed by a known model. Only the remaining
// words are searched in item names. This path is never used for garage approvals.
export function modelSearch(query:string){
  const words=query.trim().split(/\s+/u);
  if(query.length>100||words.length<2||words.length>16)return;
  for(let i=0;i<words.length-1;i++){
    for(const n of [2,1]){
      if(i+n>=words.length)continue;
      const make=makeKey(words.slice(i,i+n).join(' '));
      const models=load().get(make);
      if(!models)continue;
      for(let end=words.length;end>i+n;end--){
        const key=seriesKey(words.slice(i+n,end).join(' '));
        const ids=models.get(key);
        if(!ids)continue;
        if(end<words.length&&/^\d{1,2}$/.test(words[end])&&/^[A-Z]{1,3}$/.test(key))return;
        return {make,series:key,prefix:words.slice(0,i),suffix:words.slice(end),rest:[...words.slice(0,i),...words.slice(end)].join(' '),ids:'['+[...ids].join(',')+']'};
      }
    }
  }
}

// A qualifier is only meaningful in an already authorized garage card. Do not
// feed this interpretation into the public/archive search or infer applicability.
export function scopedModelTerms(match:NonNullable<ReturnType<typeof modelSearch>>,v:{brand:string;model:string|null;year:number|null;engine:string|null}):string|undefined{
  if(makeKey(v.brand)!==match.make)return;
  const year=v.year,engine=v.engine?.trim().toUpperCase().replace(/\s+/gu,' ').split(' ')??[];
  const engineAt=(words:string[],i:number)=>engine.some(w=>/[A-ZА-Я]/u.test(w))&&engine.some(w=>/\d/.test(w))&&engine.every((w,j)=>words[i+j]?.toUpperCase()===w);
  // An unmarked number/engine can also be an article. Consume it only at
  // the head of the model suffix with a separate plain-language search term.
  const plain=(w:string|undefined)=>!!w&&/^[A-ZА-ЯЁ]{3,}$/iu.test(w);
  function strip(words:string[],prefix:string[],card=false){
    let i=0,seenYear=false,seenEngine=false;
    for(;i<words.length;){
      const marker=words[i+1]?.toLowerCase();
      const isYear=/^(?:19|20)\d{2}$/.test(words[i]);
      const explicitYear=isYear&&['г','г.','год','года'].includes(marker??'');
      const bareYear=isYear&&(card||(!prefix.length&&(plain(words[i+1])||
        (engineAt(words,i+1)&&plain(words[i+1+engine.length])))));
      if(explicitYear||bareYear){
        if(seenYear||Number(words[i])!==year)return;
        seenYear=true;i+=explicitYear?2:1;continue;
      }
      const engineLabel=/^(?:двигатель|мотор|engine|двиг\.)[:]?$/iu.test(words[i]);
      const markedEngine=engineLabel&&(words[i].endsWith(':')||engineAt(words,i+1)||
        /^[A-ZА-Я][A-ZА-Я0-9._/-]*\d[A-ZА-Я0-9._/-]*$/iu.test(words[i+1]??''));
      const start=i+(markedEngine?1:0);
      const afterEngine=words[i+engine.length];
      const bareEngine=engineAt(words,i)&&(card||(!prefix.length&&(plain(afterEngine)||
        (/^(?:19|20)\d{2}$/.test(afterEngine??'')&&plain(words[i+engine.length+1])))));
      if(markedEngine||bareEngine){
        if(seenEngine||!engineAt(words,start))return;
        seenEngine=true;i=start+engine.length;continue;
      }
      break;
    }
    return words.slice(i);
  }
  if(seriesKey(v.model??'')!==match.series){
    // Free-text vehicle titles may include year/engine, but the longest
    // known series must agree and every extra token must be a known fact.
    const saved=modelSearch(v.brand+' '+(v.model??''));
    if(!saved||saved.make!==match.make||saved.series!==match.series||saved.prefix.length)return;
    const rest=strip(saved.suffix,[],true);
    if(!rest||rest.length)return;
  }
  const remaining=strip(match.suffix,match.prefix);
  if(!remaining)return;
  return [...match.prefix,...remaining].join(' ');
}
