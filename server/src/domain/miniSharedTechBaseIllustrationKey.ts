import {FORD_FMAX_ELECTRICAL} from './techbaseFordFmax.ts';
import {FORD_FLINE_ELECTRICAL} from './techbaseFordFline.ts';

// The F-MAX web renderer uses both the zone and the card's exact path.
// The zone alone is not a cache key: different contacts share the same zone.
// F-LINE has two different boards for the same markings (for example
// F19). The selected function and board must travel with an exact card.
const fordDiagramIds=new Set([...FORD_FMAX_ELECTRICAL,...FORD_FLINE_ELECTRICAL].map(doc=>doc.id));
export function miniSharedIllustrationKey(id:string,version:string,placementSketch:string){
 if(fordDiagramIds.has(id))return version==='r1'?id:null;
 return placementSketch;
}
