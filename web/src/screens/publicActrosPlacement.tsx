import {Actros9634A26Sketch} from './actros9634A26Sketch.tsx';
import {Actros963BodySketch} from './actros963BodySketch.tsx';
import {Actros963715Sketch,isActros963715Sketch} from './actros963715Sketch.tsx';
import {Actros963EbsWheelSketch} from './actros963EbsWheelSketch.tsx';
import {Actros963FrameEquipmentSketch} from './actros963FrameEquipmentSketch.tsx';

export function renderPublicActrosPlacement(illustration:unknown){
  if(isActros963715Sketch(illustration))return <Actros963715Sketch kind={illustration}/>;
  if(illustration==='actros-963-ebs-front'||illustration==='actros-963-ebs-rear')
    return <Actros963EbsWheelSketch axle={illustration==='actros-963-ebs-front'?'front':'rear'}/>;
  if(illustration==='actros-963-ebs-front-modulator'||illustration==='actros-963-ebs-rear-modulator')
    return <Actros963FrameEquipmentSketch kind={illustration}/>;
  if(illustration==='actros-9634-a26')return <Actros9634A26Sketch/>;
  if(illustration==='actros-9634-eapu-knorr')return <Actros963FrameEquipmentSketch kind={illustration}/>;
  if(illustration==='actros-body-air-front'||illustration==='actros-body-air-bellows'||illustration==='actros-body-air-level')
    return <Actros963BodySketch kind={illustration}/>;
  return null;
}
