import {renderToStaticMarkup} from 'react-dom/server';
import {Actros963715Sketch,type Actros963715SketchKind} from '../src/screens/actros963715Sketch.tsx';
import {ActrosDoorDtcSketch,isActrosDoorDtcSketch} from '../src/screens/actrosDoorDtcSketch.tsx';
import {ACTROS_963_DOOR_DTC} from '../../server/src/domain/techbaseActros963DoorDtc.ts';

const powershift:readonly Actros963715SketchKind[]=['actros-963-715-a5','actros-963-715-y900','actros-963-715-b505'];
// Extract only the vector artwork from the actual web components. Native Mini
// lays out the already versioned warning and caption separately.
function vectorPanels(markup:string):string[]{
 const panels=markup.match(/<svg(?:\s[^>]*|)>[\s\S]*?<\/svg>/g)??[];
 if(!panels.length||panels.length>4)throw new Error('Unexpected illustration count');
 return panels.map(svg=>{
  if(svg.length>18000||/<(?:script|foreignObject|iframe|style|a)\b|(?:href|src)\s*=|\bon\w+\s*=|url\s*\(/i.test(svg))
   throw new Error('Only self-contained trusted vectors may be exported');
  return svg.replace(/^<svg(?=\s)/,'<svg xmlns="http://www.w3.org/2000/svg"');
 });
}
export function generateMiniTechBaseIllustrations(){
 const exact=Object.fromEntries(powershift.map(key=>["r1:"+key,vectorPanels(renderToStaticMarkup(<Actros963715Sketch kind={key}/>))]));
 for(const d of ACTROS_963_DOOR_DTC){
  const key=d.illustratedMaterial?.placementSketch;
  if(!isActrosDoorDtcSketch(key)||Object.hasOwn(exact,"r1:"+key))throw new Error('Unexpected door illustration key');
  exact["r1:"+key]=vectorPanels(renderToStaticMarkup(<ActrosDoorDtcSketch kind={key}/>));
 }
 return exact;
}
