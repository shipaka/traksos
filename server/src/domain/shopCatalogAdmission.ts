import {shopSearchContainsVin} from './shopSearchTerms.ts';

/** Explicit incompatible scope, NOT a make/model or fitment algorithm.
 * Do not block a truck's passenger seat or a data/CAN bus. A mixed label that
 * explicitly includes a bus or passenger car must be reviewed separately.
 * Keep these expressions in sync with zz_20261226_shop_reference_admission.sql. */
const word='A-Za-zА-Яа-яЁё0-9_';
const nonFreightTerms=[
  '(?:автобус|микроавтобус|электробус)[а-яё]*',
  'легковуш[а-яё]*',
  'легков(?:ой|ого|ому|ым|ом|ая|ую|ые|ых|ыми)[ \\t-]+(?:автомобил[а-яё]*|машин[а-яё]*|авто)',
  'бронетехник[а-яё]*',
  'военн(?:ый|ого|ому|ым|ом|ая|ую|ые|ых|ыми)[ \\t-]+(?:автомобил|машин|грузовик|техник)[а-яё]*',
  '(?:passenger[ -]+(?:cars?|vehicles?|bus(?:es)?)|city[ -]+bus(?:es)?|coach[ -]+bus(?:es)?|bus[ -]+chassis|for[ -]+bus(?:es)?|bus[ -]+only|military[ -]+vehicles?)',
].join('|');
const explicitNonFreight=new RegExp('(^|[^'+word+'])(?:'+nonFreightTerms+')($|[^'+word+'])','i');

export type ShopReferenceText={brand:string;article:string;name:string;searchTerms?:string|null};
export type CatalogAdmissionReason='catalog_vin_like'|'catalog_nonfreight_scope';

// Only explicit VIN/ВИН labels admit spaced free-text VIN detection. The
// fixed length and final four numeric characters avoid joining ordinary words.
const labeledVin=/(^|[^A-Za-zА-Яа-яЁё0-9_])(?:VIN|ВИН)(?:[ \t]*[:=#-][ \t]*|[ \t]+)(?:[A-HJ-NPR-Z0-9][ ._/-]*){13}(?:[0-9][ ._/-]*){3}[0-9]($|[^A-Za-z0-9_])/i;
const containsExplicitVin=(value:string)=>shopSearchContainsVin(value)||labeledVin.test(value);
export function catalogArticleContainsVin(value:string){
  // Article is an exact identifier; compact only this field as the existing
  // archive does, not arbitrary title / alias text.
  return containsExplicitVin(value)||shopSearchContainsVin(value.replace(/[\s._/-]/g,''));
}
export function catalogQueryContainsVin(value:string){
  if(containsExplicitVin(value))return true;
  // A raw formatted identifier, not arbitrary title text such as
  // "brake pad 123456789". This branch needs a mixed alphanumeric segment.
  const chunks=value.split(/[\s._/-]+/).filter(Boolean);
  const compact=chunks.join('');
  if(chunks.length<2||compact.length!==17||!shopSearchContainsVin(compact)||!/[0-9]{4}$/.test(compact))return false;
  const numericChunks=chunks.filter(c=>/[0-9]/.test(c)).length;
  // Do not mistake a title followed by one ordinary part number for a
  // segmented VIN. Accept an explicitly segmented number, or the usual
  // three-character manufacturer prefix + remaining identifier.
  return numericChunks>=2||(chunks.length===2&&chunks[0]!.length===3);

}
export function catalogAdmissionReason(row:ShopReferenceText):CatalogAdmissionReason|null{
  const {brand,article,name,searchTerms=''}=row;
  const text=[brand,name,searchTerms??''];
  if(catalogArticleContainsVin(article)||text.some(containsExplicitVin))return 'catalog_vin_like';
  if(text.some(x=>explicitNonFreight.test(x)))return 'catalog_nonfreight_scope';
  return null;
}
export function catalogAdmissionMessage(reason:CatalogAdmissionReason):string{
  return reason==='catalog_vin_like'
    ?'Запись содержит VIN-подобное значение. В справочнике должны быть только номера и названия деталей, без идентификаторов машин.'
    :'Запись явно относится к легковому автомобилю, автобусу, военной или смешанной технике. Нужен отдельный подтверждённый грузовой вариант.';
}
