import type { TechDocument } from './techbase.ts';
import { parseTrakBotPartIntent } from './trakbotPartIntent.ts';
import {referenceCanonicalArticle} from './shopReferenceIdentity.ts';
import {catalogArticleContainsVin} from './shopCatalogAdmission.ts';

export type PartLookupInput={query:string;make?:string;model?:string;year?:number};
export type PartLookupRow={article:string;manufacturer:string;title:string;make:string;model:string;referenceOnly:boolean};
export type PartLookupResult={status:'match'|'clarify'|'not_found';message:string;items:PartLookupRow[]};
export type ReviewedPartRow={article:string;brand:string;name:string};

const norm=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/ё/g,'е').trim().replace(/\s+/g,' ');
const words=(s:string)=>norm(s).match(/[\p{L}\d]+/gu)?.join(' ')??'';
const sentenceContains=(text:string,needle:string)=>(' '+words(text)+' ').includes(' '+words(needle)+' ');
const makeKey=(s:string)=>{
 const v=norm(s);
 return ['mercedes','mercedes-benz','мерседес','мерседес-бенц'].includes(v)?'mercedes-benz':v;
};
const vin=/^[A-HJ-NPR-Z0-9]{17}$/i;
export const validTrakBotArticle=(s:string)=>/^[a-z0-9][a-z0-9._/-]{2,39}$/i.test(s)&&/\d/.test(s)&&!vin.test(s);
function text(s:string,max:number):boolean{
 return s.trim().length>0&&s.length<=max&&!/https?:\/\/|www\.|[\u0000-\u001f\u007f]/i.test(s);
}
export function lookupResult(status:PartLookupResult['status'],message:string,items:PartLookupRow[]=[]):PartLookupResult{
 return {status,message,items};
}
export function createTrakBotPartPlan(input:PartLookupInput){
 const q=input.query.trim();
 const containsIdentifier=(s:string)=>/\b[A-HJ-NPR-Z0-9]{17}\b|\b[^\s@]+@[^\s@]+\.[^\s@]+|(?:\+7|\+8|8[ (])[\s()\d-]{10,}/i.test(s);
 if([q,input.make??'',input.model??''].some(containsIdentifier))return {clarify:'Для подбора не нужны VIN, телефон или почта. Напишите только модель и артикул или название детали.',intent:{kind:'unrecognized' as const},make:'',model:''};
 const intent=validTrakBotArticle(q)?{kind:'article' as const,article:q,make:null}:parseTrakBotPartIntent(q);
 if(vin.test(q))return {clarify:'Это похоже на VIN. Введите артикул с детали.',intent,make:'',model:''};
 if(intent.kind==='clarify')return {clarify:intent.message,intent,make:'',model:''};
 if(intent.kind==='unrecognized')return {clarify:'Уточните название детали или введите точный артикул с маркировки.',intent,make:'',model:''};
 const typed=(input.make??'').trim();
 const make=typed||intent.make||'';
 const model=(input.model??'').trim();
 if(typed&&intent.make&&makeKey(typed)!==makeKey(intent.make))return {clarify:'Марка в запросе не совпала с выбранной машиной. Уточните машину.',intent,make,model};
 if(intent.kind==='part-name'&&intent.category!=='trailer-transfer-cable'&&!intent.searchQuery&&(!make||!model))return {clarify:'Укажите марку и точную модель машины или введите артикул.',intent,make,model};
 return {intent,make,model,clarify:null};
}
type LookupPlan=ReturnType<typeof createTrakBotPartPlan>;
export function confirmedTechBaseParts(docs: readonly TechDocument[],p:LookupPlan,year?:number):PartLookupRow[]{
 if(p.clarify||!p.make||!p.model||p.intent.kind==='clarify'||p.intent.kind==='unrecognized')return [];
 const intent=p.intent;
 return docs.flatMap((d):PartLookupRow[]=>{
  const part=d.illustratedMaterial?.part;
  if(d.audience!=='driver'||d.kind!=='truck'||d.access!=='open'||d.applicability!=='model'||!d.vehicleMake||
     makeKey(d.vehicleMake)!==makeKey(p.make)||!d.models.some(m=>norm(m)===norm(p.model))||
     d.illustratedMaterial?.status!=='approved'||part?.fit!=='confirmed'||
     !validTrakBotArticle(part.article)||!text(part.manufacturer,100)||!text(d.title,250))return [];
  if((d.modelYearFrom||d.modelYearTo)&&year===undefined)return [];
  if(year!==undefined&&(year<(d.modelYearFrom??1980)||year>(d.modelYearTo??2100)))return [];
  if(intent.kind==='article' ? norm(intent.article)!==norm(part.article) :
    ![d.title,...(d.catalogSearchAliases??[])].some(label=>sentenceContains(label,intent.label)))return [];
  return [{article:part.article,manufacturer:part.manufacturer,title:d.title,make:d.vehicleMake,model:p.model,referenceOnly:false}];
 });
}
export function combineTrakBotPartReferences(tech: readonly PartLookupRow[],catalog: readonly ReviewedPartRow[],exactArticle?:string):PartLookupRow[]{
 const count=new Map<string,PartLookupRow>();
 const key=(row:PartLookupRow)=>norm(row.manufacturer)+'\0'+norm(row.article);
 for(const i of tech)count.set(key(i),i);
 // Stock, price, URL, source notes, supplier IDs and customer info are never selected.
 for(const c of catalog){
   // Only the requested exact reference branch accepts an approved display
   // format with spaces. Never change intent parsing, TechBase confirmed
   // model/fitment, ordinary name matching, price or availability.
   if(catalogArticleContainsVin(c.article)||!text(c.brand,100)||!text(c.name,250))continue;
   if(exactArticle===undefined){
     if(!validTrakBotArticle(c.article))continue;
   }else{
     const canonical=referenceCanonicalArticle(c.article);
     const validFormatted=/^[a-z0-9][a-z0-9 ._/-]{2,99}$/i.test(c.article)&&validTrakBotArticle(canonical);
     if(catalogArticleContainsVin(exactArticle)||(!validTrakBotArticle(c.article)&&!validFormatted)||
       canonical!==referenceCanonicalArticle(exactArticle))continue;
   }
   const i={article:c.article,manufacturer:c.brand,title:c.name,make:'',model:'',referenceOnly:true};
   if(!count.has(key(i)))count.set(key(i),i);
 }
 return [...count.values()].slice(0,8);
}
