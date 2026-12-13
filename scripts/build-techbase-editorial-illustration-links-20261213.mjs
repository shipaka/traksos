import {createHash} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const root=new URL('../server/data/dtc-editorial/',import.meta.url);
const slug='([a-z0-9][a-z0-9-]*\\.svg)';
const accepted={
 ru:[new RegExp('^illustrations/'+slug+' — '),new RegExp('^'+slug+': '),new RegExp('^Авторская карта выбора группы '+slug+'; ')],
 en:[new RegExp('^illustrations/'+slug+' — '),new RegExp('^'+slug+': '),new RegExp('^Original diagnostic index '+slug+'; ')],
};
const keyFields=['package','make','protocol','ecu','variant','code'];
const groupFields=keyFields.slice(0,-1);
export function explicitAsset(text,locale){
 if(typeof text!=='string'||!text.trim())return null;
 const matches=text.match(/[a-z0-9][a-z0-9-]*\.svg/gi)??[];
 if(matches.length!==1)throw Error('Missing or ambiguous explicit local SVG reference');
 for(const pattern of accepted[locale]??[]){
   const m=pattern.exec(text);
   if(m&&m[1]===matches[0])return m[1];
 }
 throw Error('Unsupported explicit local SVG reference');
}
export function linkedAsset(card,known){
 const ru=explicitAsset(card.editorial?.ru?.illustrations,'ru');
 const en=explicitAsset(card.editorial?.en?.illustrations,'en');
 if(ru!==en)throw Error('RU/EN references differ or one translation is missing');
 if(ru&&!known.has(ru))throw Error('SVG not found in the editorial directory');
 return ru;
}
function blob(bytes){return createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');}
export function groupKey(card){
 return JSON.stringify(groupFields.map(k=>{
   if(typeof card[k]!=='string'||!card[k].trim())throw Error('Missing exact archive scope field: '+k);
   return card[k];
 }));
}
export function indexPacks(packs,assets){
 const known=new Set(assets.keys()), keys=new Set(), groups=new Map(), byAsset=new Map(), noLinksByPack={};
 for(const [file,{rows,sha}] of packs){
   for(const [row,card] of rows.entries()){
     const scope=groupKey(card),code=card.code;
     if(typeof code!=='string'||!code.trim())throw Error('Missing exact archive code');
     const key=JSON.stringify([scope,code]);
     if(keys.has(key))throw Error('Duplicate exact archive key');
     keys.add(key);
     const asset=linkedAsset(card,known);
     const g=groups.get(scope)??{cards:0,linked:0};
     g.cards++;g.linked+=Number(!!asset);groups.set(scope,g);
     if(!asset){noLinksByPack[file]=(noLinksByPack[file]??0)+1;continue;}
     const route=byAsset.get(asset)??new Map();
     const loc=JSON.stringify([file,scope]);
     const link=route.get(loc)??{file,sourceBlob:sha,scope:JSON.parse(scope),rowIndices:[]};
     link.rowIndices.push(row);route.set(loc,link);byAsset.set(asset,route);
   }
 }
 const routes=[...byAsset.keys()].sort().map(asset=>{
   const linked=[...byAsset.get(asset).values()];
   return {asset,sourceBlob:assets.get(asset),reuseNeedsExactScope:new Set(linked.map(x=>JSON.stringify(x.scope))).size>1,
     linkedCards:linked.reduce((n,x)=>n+x.rowIndices.length,0),linked};
 });
 const totals={packs:packs.size,exactCards:keys.size,withExplicitSvg:routes.reduce((n,r)=>n+r.linkedCards,0),withoutExplicitSvg:Object.values(noLinksByPack).reduce((a,b)=>a+b,0),
   exactScopes:groups.size,scopesWithLinks:[...groups.values()].filter(g=>g.linked).length,svgFilesReferenced:routes.length,
   svgFilesSharedAcrossScopes:routes.filter(r=>r.reuseNeedsExactScope).length};
 return {kind:'editorial_exact_links_only',publish:false,scopeFields:groupFields,rowIndex:'zero-based index in source cards array; verify the source blob before use',
   totals,noLinksByPack,routes};
}
export async function build(){
 const assets=new Map(),packs=new Map();
 for(const file of (await readdir(new URL('illustrations/',root))).filter(x=>x.endsWith('.svg')).sort()){
   const bytes=await readFile(new URL('illustrations/'+file,root));assets.set(file,blob(bytes));
 }
 for(const file of (await readdir(root)).filter(x=>x.endsWith('-cards.json')).sort()){
   const bytes=await readFile(new URL(file,root));const j=JSON.parse(bytes);
   if(j.schema!==1||!Array.isArray(j.cards))throw Error('Unsupported archive card pack: '+file);
   packs.set(file,{rows:j.cards,sha:blob(bytes)});
 }
 return indexPacks(packs,assets);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===pathToFileURL(fileURLToPath(import.meta.url)).href){
 console.log(JSON.stringify(await build()));
}
