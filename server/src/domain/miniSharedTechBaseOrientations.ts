import {techBaseIllustratedVersionForRoles} from './techbase.ts';
import {readMiniTechBaseIllustration} from './miniSharedTechBaseIllustration.ts';
import {IVECO_EUROCARGO_BODY} from './techbaseIvecoEurocargoBody.ts';
import {IVECO_STRALIS_BODY} from './techbaseIvecoStralisBody.ts';
import {RENAULT_T_CAB_LIGHT} from './techbaseRenaultCabLight.ts';
import {RENAULT_T_TRAILER} from './techbaseRenaultTrailer.ts';

const approvedOrientationSources=[...IVECO_EUROCARGO_BODY,...IVECO_STRALIS_BODY,...RENAULT_T_CAB_LIGHT,...RENAULT_T_TRAILER];
const exact=(value:string)=>value.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' ');
export type MiniOrientationSelector={make:string;model:string};
export type MiniOrientationSummary={id:string;version:'r1';title:string;system:string};

export async function listMiniSharedOrientations(roles:readonly string[],selector:MiniOrientationSelector):Promise<MiniOrientationSummary[]>{
 const make=exact(selector.make),model=exact(selector.model);
 if(!make||!model)return [];
 const items:MiniOrientationSummary[]=[];
 for(const doc of approvedOrientationSources){
  if(doc.kind!=='truck'||doc.audience!=='master'||!doc.vehicleMake||exact(doc.vehicleMake)!==make||
    !doc.models.some(candidate=>exact(candidate)===model))continue;
  const card=techBaseIllustratedVersionForRoles(roles,'master',doc.id,'r1');
  const figure=card?.illustratedMaterial;
  if(!card||figure?.status!=='approved'||!figure.notes||!figure.placementSketch||
    !await readMiniTechBaseIllustration(figure.placementSketch,'r1'))continue;
  items.push({id:card.id,version:'r1',title:card.title,system:card.system});
 }
 return items;
}
