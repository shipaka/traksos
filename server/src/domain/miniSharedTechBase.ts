import {techBaseForRoles,techBaseIllustratedVersionForRoles} from './techbase.ts';

export type MiniSharedFaultSelector = {make:string;model:string;ecu:string;code:string;version:string;year?:number};
export const MINI_FAULT_REFERENCE_WARNING='Справочно: год выпуска не подтверждён полностью. Не считать карточку точной для этой машины.';
export type MiniFaultYearMatch='exact'|'reference-only'|'not-found';

const normalize=(value:string)=>value.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' ');
const validYear=(value:number)=>Number.isInteger(value)&&value>=1900&&value<=2100;

// A source's lower bound is not a production range. A user-entered year
// cannot fill in the missing upper bound or establish the ECU variant.
export function miniFaultYearMatch(year?:number,from?:number,to?:number):MiniFaultYearMatch {
 if((year!==undefined&&!validYear(year))||(from!==undefined&&!validYear(from))||
  (to!==undefined&&!validYear(to))||(from!==undefined&&to!==undefined&&from>to))return 'not-found';
 if(year!==undefined&&(from!==undefined&&year<from||to!==undefined&&year>to))return 'not-found';
 return year!==undefined&&from!==undefined&&to!==undefined?'exact':'reference-only';
}

// Use the same documents, approval and resolver as the web catalog. A make or
// DTC alone does not establish a fit; do not resolve competing matches.
export function resolveMiniSharedFault(roles:readonly string[],selector:MiniSharedFaultSelector){
 const matches=techBaseForRoles(roles,'master').flatMap(doc=>{
  const key=doc.materialDiagnosticKey;
  if(doc.kind!=='truck'||doc.type!=='diagnostics'||doc.audience!=='master'||!doc.vehicleMake||!key)return [];
  if(normalize(doc.vehicleMake)!==normalize(selector.make)||!doc.models.some(model=>normalize(model)===normalize(selector.model))
   ||normalize(key.ecu)!==normalize(selector.ecu)||normalize(key.code)!==normalize(selector.code))return [];
  const scope=miniFaultYearMatch(selector.year,doc.modelYearFrom,doc.modelYearTo);
  if(scope==='not-found')return [];
  const card=techBaseIllustratedVersionForRoles(roles,'master',doc.id,selector.version);
  if(card?.illustratedMaterial.status!=='approved'||!card.illustratedMaterial.notes)return [];
  // Older Mini clients display material.warning but do not know matchScope.
  // Preserve the full original warning and put the year caveat first.
  const material=scope==='reference-only'?{...card,warning:MINI_FAULT_REFERENCE_WARNING+' '+card.warning}:card;
  return [{kind:scope,material}] as const;
 });
 if(matches.length>1)return {kind:'ambiguous'} as const;
 return matches.length===1?matches[0]:{kind:'not-found'} as const;
}
