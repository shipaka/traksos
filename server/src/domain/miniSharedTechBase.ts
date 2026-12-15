import {techBaseForRoles,techBaseIllustratedVersionForRoles} from './techbase.ts';

export type MiniSharedFaultSelector = {make:string;model:string;ecu:string;code:string;version:string};

const normalize=(value:string)=>value.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' ');

// Use the same documents, approval and resolver as the web catalog. A make or
// DTC alone does not establish a fit; do not resolve competing matches.
export function resolveMiniSharedFault(roles:readonly string[],selector:MiniSharedFaultSelector){
 const matches=techBaseForRoles(roles,'master').flatMap(doc=>{
  const key=doc.materialDiagnosticKey;
  if(doc.kind!=='truck'||doc.type!=='diagnostics'||doc.audience!=='master'||!doc.vehicleMake||!key)return [];
  if(normalize(doc.vehicleMake)!==normalize(selector.make)||!doc.models.some(model=>normalize(model)===normalize(selector.model))
   ||normalize(key.ecu)!==normalize(selector.ecu)||normalize(key.code)!==normalize(selector.code))return [];
  const card=techBaseIllustratedVersionForRoles(roles,'master',doc.id,selector.version);
  return card?.illustratedMaterial.status==='approved'&&card.illustratedMaterial.notes ? [card] : [];
 });
 if(matches.length>1)return {kind:'ambiguous'} as const;
 return matches[0]?{kind:'exact',material:matches[0]} as const:{kind:'not-found'} as const;
}
