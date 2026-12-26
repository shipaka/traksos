import {renderToStaticMarkup} from 'react-dom/server';
import {Actros963715Sketch,type Actros963715SketchKind} from '../src/screens/actros963715Sketch.tsx';
import {ActrosDoorDtcSketch,isActrosDoorDtcSketch} from '../src/screens/actrosDoorDtcSketch.tsx';
import {ACTROS_963_DOOR_DTC} from '../../server/src/domain/techbaseActros963DoorDtc.ts';
import {ActrosCpcPedalSketch,isActrosCpcPedalSketch} from '../src/screens/actrosCpcPedalSketch.tsx';
import {ActrosRetarderDtcSketch,isActrosRetarderDtcSketch} from '../src/screens/actrosRetarderDtcSketch.tsx';
import {ACTROS_963_CPC_PEDAL} from '../../server/src/domain/techbaseActros963CpcPedal.ts';
import {ACTROS_963_RETARDER_DTC} from '../../server/src/domain/techbaseActros963RetarderDtc.ts';
import {ActrosTcmValveBranchSketch,isActrosTcmValveBranch} from '../src/screens/actrosTcmValveBranchSketch.tsx';
import {ActrosShiftNodeSketch,isActrosShiftNodeSketch} from '../src/screens/actrosShiftNodeSketch.tsx';
import {ACTROS_963_TCM_VALVES} from '../../server/src/domain/techbaseActros963TcmValves.ts';
import {ACTROS_963_TCM_SINGLE_VALVES,ACTROS_963_TCM_SHIFT_VALVES,ACTROS_963_TCM_LAST_VALVES} from '../../server/src/domain/techbaseActros963TcmSingleValves.ts';
import {ACTROS_963_TCM_SENSOR_DTC} from '../../server/src/domain/techbaseActros963TcmSensorDtc.ts';

import {IvecoBodyOrientation,isIvecoBodyOrientationId} from '../src/screens/techbaseIvecoBodyOrientation20261216.tsx';
import {RenaultTReferenceSketch,isRenaultTSketch} from '../src/screens/renaultTReferenceSketch.tsx';
import {FordFmaxCircuitSketch,isFordFmaxCircuitKey} from '../src/screens/fordFmaxCircuitSketch.tsx';
import {VolvoFh4WiperSketch,isVolvoFh4WiperSketch} from '../src/screens/volvoFh4WiperSketch.tsx';
import {VolvoFh4DoorSketch,isVolvoFh4DoorSketch} from '../src/screens/volvoFh4DoorSketch.tsx';
import {VolvoFh4ClimateSketch,isVolvoFh4ClimateSketch} from '../src/screens/volvoFh4ClimateSketch.tsx';
import {IVECO_EUROCARGO_BODY} from '../../server/src/domain/techbaseIvecoEurocargoBody.ts';
import {IVECO_STRALIS_BODY} from '../../server/src/domain/techbaseIvecoStralisBody.ts';
import {RENAULT_T_CAB_LIGHT} from '../../server/src/domain/techbaseRenaultCabLight.ts';
import {RENAULT_T_TRAILER} from '../../server/src/domain/techbaseRenaultTrailer.ts';
import {VOLVO_FH4_WIPER} from '../../server/src/domain/techbaseVolvoFh4Wiper.ts';
import {VOLVO_FH4_DOORS} from '../../server/src/domain/techbaseVolvoFh4Doors.ts';
import {VOLVO_FH4_CLIMATE} from '../../server/src/domain/techbaseVolvoFh4Climate.ts';
import {FORD_FMAX_ELECTRICAL} from '../../server/src/domain/techbaseFordFmax.ts';
import {FORD_FLINE_ELECTRICAL} from '../../server/src/domain/techbaseFordFline.ts';
import {FordFlineFuseSketch,isFordFlineFuseSketch,validFlinePositions} from '../src/screens/fordFlineFuseSketch.tsx';
import {VolvoFh4BodyLightsSketch,isVolvoFh4BodyLightsSketch} from '../src/screens/volvoFh4BodyLightsSketch.tsx';
import {VOLVO_FH4_BODY_LIGHTS} from '../../server/src/domain/techbaseVolvoFh4BodyLights.ts';
import {VolvoFh4CabIoSketch,isVolvoFh4CabIoSketch} from '../src/screens/volvoFh4CabIoSketch.tsx';
import {VOLVO_FH4_CAB_IO} from '../../server/src/domain/techbaseVolvoFh4CabIo.ts';
import {VolvoFh4CabTiltBodyBuilderSketch,isVolvoFh4CabTiltBodyBuilderSketch} from '../src/screens/volvoFh4CabTiltBodyBuilderSketch.tsx';
import {VOLVO_FH4_CAB_TILT_BODY_BUILDER} from '../../server/src/domain/techbaseVolvoFh4CabTiltBodyBuilder.ts';
import {VolvoFh4ComfortSketch,isVolvoFh4ComfortSketch} from '../src/screens/volvoFh4ComfortSketch.tsx';
import {VOLVO_FH4_COMFORT} from '../../server/src/domain/techbaseVolvoFh4Comfort.ts';
import {Maz5440SBatterySketch,isMaz5440SBatterySketch} from '../src/screens/maz5440SBatterySketch.tsx';
import {MAZ_5440_S_BATTERY} from '../../server/src/domain/techbaseMaz5440SBattery.ts';
import {Maz5440SLampSketch,isMaz5440SLampSketch} from '../src/screens/maz5440SLampSketch.tsx';
import {MAZ_5440_S_LAMPS} from '../../server/src/domain/techbaseMaz5440SLamps.ts';
import {miniSharedIllustrationKey} from '../../server/src/domain/miniSharedTechBaseIllustrationKey.ts';
import type {TechDocument} from '../../server/src/domain/techbase.ts';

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
 const add=(docs:readonly TechDocument[],render:(key:string,path:readonly string[])=>string)=>{
  for(const d of docs){
   const f=d.illustratedMaterial;
   if(d.audience!=='master'||d.kind!=='truck'||f?.status!=='approved'||!f.notes||f.version!=='r1'||!f.placementSketch)
     throw new Error('Unapproved Mini orientation '+d.id);
   const key=miniSharedIllustrationKey(d.id,f.version,f.placementSketch);
   if(!key)throw new Error('Unsupported exact orientation revision '+d.id);
   const id=f.version+':'+key;
   if(Object.hasOwn(exact,id))throw new Error('Unexpected shared orientation key '+id);
   exact[id]=vectorPanels(render(f.placementSketch,f.path));
  }
 };
 // Reviewed Actros BM963 diagnostic cards may share a functional sketch within
 // one exact ECU group. Validate every card before deduplicating the artwork;
 // the server still selects the individual material and its own warnings.
 const addActrosDtc=(docs:readonly TechDocument[],ecu:'A3'|'A11'|'A5',render:(key:string)=>string)=>{
  const grouped=new Map<string,TechDocument>();
  for(const d of docs){
   const f=d.illustratedMaterial;
   if(d.kind!=='truck'||d.audience!=='master'||d.vehicleMake!=='Mercedes-Benz'||
      d.models?.length!==1||d.models[0]!=='Actros MP4'||d.modelYearFrom!==2011||
      d.materialDiagnosticKey?.ecu!==ecu||f?.status!=='approved'||f.version!=='r1'||!f.notes||!f.placementSketch)
    throw new Error('Unsupported Actros diagnostic illustration '+d.id);
   grouped.set(f.placementSketch,d);
  }
  add([...grouped.values()],render);
 };
 addActrosDtc(ACTROS_963_CPC_PEDAL.filter(d=>d.materialDiagnosticKey),'A3',key=>{
  if(!isActrosCpcPedalSketch(key))throw new Error('Unexpected CPC diagnostic illustration');
  return renderToStaticMarkup(<ActrosCpcPedalSketch kind={key}/>);
 });
 addActrosDtc(ACTROS_963_RETARDER_DTC,'A11',key=>{
  if(!isActrosRetarderDtcSketch(key))throw new Error('Unexpected RCM diagnostic illustration');
  return renderToStaticMarkup(<ActrosRetarderDtcSketch kind={key}/>);
 });
 addActrosDtc([...ACTROS_963_TCM_VALVES,...ACTROS_963_TCM_SINGLE_VALVES,...ACTROS_963_TCM_SHIFT_VALVES,...ACTROS_963_TCM_LAST_VALVES],'A5',key=>{
  if(!isActrosTcmValveBranch(key))throw new Error('Unexpected PowerShift valve branch illustration');
  return renderToStaticMarkup(<ActrosTcmValveBranchSketch kind={key}/>);
 });
 addActrosDtc(ACTROS_963_TCM_SENSOR_DTC,'A5',key=>{
  if(!isActrosShiftNodeSketch(key))throw new Error('Unexpected PowerShift sensor illustration');
  return renderToStaticMarkup(<ActrosShiftNodeSketch kind={key}/>);
 });
 add([...IVECO_EUROCARGO_BODY,...IVECO_STRALIS_BODY],key=>{
  if(!isIvecoBodyOrientationId(key))throw new Error('Unexpected Iveco orientation');
  return renderToStaticMarkup(<IvecoBodyOrientation id={key}/>);
 });
 add([...RENAULT_T_CAB_LIGHT,...RENAULT_T_TRAILER],key=>{
  if(!isRenaultTSketch(key))throw new Error('Unexpected Renault orientation');
  return renderToStaticMarkup(<RenaultTReferenceSketch kind={key}/>);
 });
 add(VOLVO_FH4_WIPER,key=>{
  if(!isVolvoFh4WiperSketch(key))throw new Error('Unexpected Volvo FH4 wiper orientation');
  return renderToStaticMarkup(<VolvoFh4WiperSketch kind={key}/>);
 });
 add(FORD_FMAX_ELECTRICAL,(key,path)=>{
  if(!isFordFmaxCircuitKey(key)||path.length!==3)throw new Error('Unexpected Ford F-MAX orientation');
  return renderToStaticMarkup(<FordFmaxCircuitSketch kind={key} path={[path[0],path[1],path[2]]}/>);
 });
 add(VOLVO_FH4_DOORS,key=>{
  if(!isVolvoFh4DoorSketch(key))throw new Error('Unexpected Volvo FH4 door orientation');
  return renderToStaticMarkup(<VolvoFh4DoorSketch kind={key}/>);
 });
 add(VOLVO_FH4_CLIMATE,key=>{
  if(!isVolvoFh4ClimateSketch(key))throw new Error('Unexpected Volvo FH4 climate orientation');
  return renderToStaticMarkup(<VolvoFh4ClimateSketch kind={key}/>);
 });
 add(VOLVO_FH4_BODY_LIGHTS,key=>{
  if(!isVolvoFh4BodyLightsSketch(key))throw new Error('Unexpected Volvo FH4 body-lights orientation');
  return renderToStaticMarkup(<VolvoFh4BodyLightsSketch kind={key}/>);
 });
 add(VOLVO_FH4_CAB_IO,key=>{
  if(!isVolvoFh4CabIoSketch(key))throw new Error('Unexpected Volvo FH4 cab-io orientation');
  return renderToStaticMarkup(<VolvoFh4CabIoSketch kind={key}/>);
 });
 add(VOLVO_FH4_CAB_TILT_BODY_BUILDER,key=>{
  if(!isVolvoFh4CabTiltBodyBuilderSketch(key))throw new Error('Unexpected Volvo FH4 aux orientation');
  return renderToStaticMarkup(<VolvoFh4CabTiltBodyBuilderSketch kind={key}/>);
 });
 add(VOLVO_FH4_COMFORT,key=>{
  if(!isVolvoFh4ComfortSketch(key))throw new Error('Unexpected Volvo FH4 comfort orientation');
  return renderToStaticMarkup(<VolvoFh4ComfortSketch kind={key}/>);
 });
 add(FORD_FLINE_ELECTRICAL,(key,path)=>{
  if(!isFordFlineFuseSketch(key)||path.length!==3||!validFlinePositions(key,path[1]))
   throw new Error('Unsupported exact Ford F-LINE fuse board or slot');
  return renderToStaticMarkup(<FordFlineFuseSketch kind={key} label={path[1]}/>);
 });
 add(MAZ_5440_S_BATTERY,key=>{
  if(!isMaz5440SBatterySketch(key))throw new Error('Unsupported exact MAZ battery orientation');
  return renderToStaticMarkup(<Maz5440SBatterySketch kind={key}/>);
 });
 // Lamp functions in one housing share its verified geometry, not a pinout.
 const lampHousingCards=[...new Map(MAZ_5440_S_LAMPS.map(doc=>[doc.illustratedMaterial?.placementSketch,doc])).values()];
 add(lampHousingCards,key=>{
  if(!isMaz5440SLampSketch(key))throw new Error('Unsupported exact MAZ lamp housing');
  return renderToStaticMarkup(<Maz5440SLampSketch kind={key}/>);
 });
 return exact;
}
