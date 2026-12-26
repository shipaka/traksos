import { readFileSync } from 'node:fs';

/** Exact reference-only numbers from our separately checked public Mini evidence.
 * This module has no imports from the product or supplier layers. */
type Entry={brand:string;article:string;family:string;sourceUrl:string;sourceLocator:string;miniSource:string};
const hosts=new Set(['www.haldex.com','aftermarket.zf.com']);
export function diagnosticNumber(value:string){
  return !(/[^0-9 ]/.test(value))&&/^[0-9]+(?: [0-9]+)*$/.test(value)&&value.length<=21&&/^[0-9]{9,11}$/.test(value.replace(/ /g,''))?value.replace(/ /g,''):null;
}
function readEntries(){
  const raw=JSON.parse(readFileSync(new URL('../shop-data/diagnostic-references.json',import.meta.url),'utf8'));
  if(raw.version!==1||raw.scope!=='civilian-trailer-diagnostic-exact-reference-only'||!Array.isArray(raw.entries))
    throw new Error('Invalid diagnostic reference snapshot');
  const entries=new Map<string,Entry>();
  for(const x of raw.entries){
    if(!x||!['HALDEX','WABCO'].includes(x.brand)||typeof x.article!=='string'||diagnosticNumber(x.article)!==x.article||
       !['EB+ Gen1','EB+ Gen2','EB+ Gen3','EB+ 4.0','iEBS'].includes(x.family)||
       typeof x.sourceLocator!=='string'||!['MiniPartCatalog.kt','CatalogModuleParts.kt'].includes(x.miniSource)||
       entries.has(x.article))throw new Error('Invalid or ambiguous diagnostic reference');
    const url=new URL(x.sourceUrl);
    if(url.protocol!=='https:'||!hosts.has(url.hostname)||url.username||url.password||url.port)
      throw new Error('Invalid reference provenance');
    entries.set(x.article,x);
  }
  return entries;
}
let snapshot:Map<string,Entry>|undefined;
export function diagnosticExactReferences(query:string){
  const number=diagnosticNumber(query);
  if(!number)return [];
  snapshot??=readEntries();
  const entry=snapshot.get(number);
  return entry?[{brand:entry.brand,article:entry.article,family:entry.family,sourceUrl:entry.sourceUrl}]:[];
}
