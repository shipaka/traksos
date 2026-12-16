import {vehiclePlateSearchKey} from './vehiclePlateSearch.ts';

type TrailerSummary={brand:string;model:string;plate:string;year:number|null};
const lower=(value:string)=>value.trim().toLocaleLowerCase('ru-RU');
const plateCompact=(value:string)=>lower(value).replace(/[\s\u2010-\u2015-]+/g,'');
export function garageTrailerMatches(trailer:TrailerSummary,search:string):boolean{
  const query=lower(search);
  if(!query)return true;
  if([trailer.brand,trailer.model,trailer.plate].join(' ').toLocaleLowerCase('ru-RU').includes(query))return true;
  if(trailer.year!==null&&String(trailer.year)===query)return true;
  const compact=plateCompact(query),plate=plateCompact(trailer.plate);
  if(!compact||!plate)return false;
  if(plate.includes(compact))return true;
  // Only fold visually equivalent scripts for a complete recognized plate.
  // Never transliterate arbitrary model names or partial plate strings.
  const key=vehiclePlateSearchKey(compact);
  return !!key&&key===vehiclePlateSearchKey(plate);
}
