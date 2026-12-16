import {techBaseIllustratedVersionForRoles} from './techbase.ts';
import {readMiniTechBaseIllustration} from './miniSharedTechBaseIllustration.ts';
import {IVECO_EUROCARGO_BODY} from './techbaseIvecoEurocargoBody.ts';
import {IVECO_STRALIS_BODY} from './techbaseIvecoStralisBody.ts';
import {RENAULT_T_CAB_LIGHT} from './techbaseRenaultCabLight.ts';
import {RENAULT_T_TRAILER} from './techbaseRenaultTrailer.ts';
import {VOLVO_FH4_WIPER} from './techbaseVolvoFh4Wiper.ts';
import {VOLVO_FH4_DOORS} from './techbaseVolvoFh4Doors.ts';
import {VOLVO_FH4_CLIMATE} from './techbaseVolvoFh4Climate.ts';
import {FORD_FMAX_ELECTRICAL} from './techbaseFordFmax.ts';
import {FORD_FLINE_ELECTRICAL} from './techbaseFordFline.ts';
import {VOLVO_FH4_BODY_LIGHTS} from './techbaseVolvoFh4BodyLights.ts';
import {VOLVO_FH4_CAB_IO} from './techbaseVolvoFh4CabIo.ts';
import {VOLVO_FH4_CAB_TILT_BODY_BUILDER} from './techbaseVolvoFh4CabTiltBodyBuilder.ts';
import {VOLVO_FH4_COMFORT} from './techbaseVolvoFh4Comfort.ts';
import {MAZ_5440_S_BATTERY} from './techbaseMaz5440SBattery.ts';
import {MAZ_5440_S_LAMPS} from './techbaseMaz5440SLamps.ts';
import {miniSharedIllustrationKey} from './miniSharedTechBaseIllustrationKey.ts';

const flineCircuitIds=new Set(FORD_FLINE_ELECTRICAL.map(doc=>doc.id));
const approvedOrientationSources=[...IVECO_EUROCARGO_BODY,...IVECO_STRALIS_BODY,...RENAULT_T_CAB_LIGHT,...RENAULT_T_TRAILER,...VOLVO_FH4_WIPER,...VOLVO_FH4_DOORS,...VOLVO_FH4_CLIMATE,...FORD_FMAX_ELECTRICAL,...FORD_FLINE_ELECTRICAL,...VOLVO_FH4_BODY_LIGHTS,...VOLVO_FH4_CAB_IO,...VOLVO_FH4_CAB_TILT_BODY_BUILDER,...VOLVO_FH4_COMFORT,...MAZ_5440_S_BATTERY,...MAZ_5440_S_LAMPS];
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
  if(!card||figure?.status!=='approved'||!figure.notes||!figure.placementSketch)continue;
  const key=miniSharedIllustrationKey(card.id,card.version,figure.placementSketch);
  if(!key||!await readMiniTechBaseIllustration(key,card.version))continue;
  // Only the approved F-LINE catalogue splits the list by physical board.
  // Leave the actual shared web card and its system unchanged.
  const system=flineCircuitIds.has(card.id)?figure.path[0]:card.system;
  items.push({id:card.id,version:'r1',title:card.title,system});
 }
 return items;
}
