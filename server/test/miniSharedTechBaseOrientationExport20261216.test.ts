import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseMiniTechBaseIllustrations,readMiniTechBaseIllustration} from '../src/domain/miniSharedTechBaseIllustration.ts';
import {IVECO_EUROCARGO_BODY} from '../src/domain/techbaseIvecoEurocargoBody.ts';
import {IVECO_STRALIS_BODY} from '../src/domain/techbaseIvecoStralisBody.ts';
import {RENAULT_T_CAB_LIGHT} from '../src/domain/techbaseRenaultCabLight.ts';
import {RENAULT_T_TRAILER} from '../src/domain/techbaseRenaultTrailer.ts';
import {VOLVO_FH4_WIPER} from '../src/domain/techbaseVolvoFh4Wiper.ts';
import {VOLVO_FH4_DOORS} from '../src/domain/techbaseVolvoFh4Doors.ts';
import {VOLVO_FH4_CLIMATE} from '../src/domain/techbaseVolvoFh4Climate.ts';
import {FORD_FMAX_ELECTRICAL} from '../src/domain/techbaseFordFmax.ts';
import {VOLVO_FH4_BODY_LIGHTS} from '../src/domain/techbaseVolvoFh4BodyLights.ts';
import {VOLVO_FH4_CAB_IO} from '../src/domain/techbaseVolvoFh4CabIo.ts';
import {VOLVO_FH4_CAB_TILT_BODY_BUILDER} from '../src/domain/techbaseVolvoFh4CabTiltBodyBuilder.ts';
import {VOLVO_FH4_COMFORT} from '../src/domain/techbaseVolvoFh4Comfort.ts';
import {miniSharedIllustrationKey} from '../src/domain/miniSharedTechBaseIllustrationKey.ts';

import {FORD_FLINE_ELECTRICAL} from '../src/domain/techbaseFordFline.ts';
import {MAZ_5440_S_BATTERY} from '../src/domain/techbaseMaz5440SBattery.ts';
import {MAZ_5440_S_LAMPS} from '../src/domain/techbaseMaz5440SLamps.ts';

test('approved Iveco, Renault, Volvo and Ford orientations reuse exact web vectors in Mini manifest',
 {skip:process.env.QA_REQUIRE_MINI_FIGURES!=='1'},async()=>{
 const source=new URL('../generated/mini-techbase-illustrations.json',import.meta.url);
 const manifest=parseMiniTechBaseIllustrations(await readFile(source,'utf8'));
 const groups=[IVECO_EUROCARGO_BODY,IVECO_STRALIS_BODY,RENAULT_T_CAB_LIGHT,RENAULT_T_TRAILER,VOLVO_FH4_WIPER,VOLVO_FH4_DOORS,VOLVO_FH4_CLIMATE,FORD_FMAX_ELECTRICAL,VOLVO_FH4_BODY_LIGHTS,VOLVO_FH4_CAB_IO,VOLVO_FH4_CAB_TILT_BODY_BUILDER,VOLVO_FH4_COMFORT,FORD_FLINE_ELECTRICAL,MAZ_5440_S_BATTERY];
 assert.deepEqual(groups.map(g=>g.length),[8,8,10,6,12,12,11,22,10,12,12,12,44,10]);
 const keys=new Set<string>();
 for(const card of groups.flat()){
  const f=card.illustratedMaterial;
  assert.ok(f?.placementSketch);
  const renderKey=miniSharedIllustrationKey(card.id,'r1',f.placementSketch);
  assert.ok(renderKey);
  const key=f.version+':'+renderKey;
  assert.ok(!keys.has(key));keys.add(key);
  // Every approved orientation must fit the Android reader's detail fields.
  const textFits=(value:string,limit:number)=>value.trim().length>0&&value.length<=limit&&!/[\u0000-\u001f\u007f-\u009f]/.test(value);
  assert.ok(textFits(card.title,250),card.id);
  if(card.id.startsWith('volvo-fh4-')){
   assert.equal(f.path.length,3,card.id);
   assert.ok(f.path.every(part=>textFits(part,38)),card.id);
   assert.ok(textFits(f.caption,250),card.id);
   for(const note of Object.values(f.notes??{}))assert.ok(textFits(note,350),card.id);
  }
  const panels=manifest[key];
  assert.equal(panels?.length,1);
  assert.match(panels[0],/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(panels[0],/data-(iveco-orientation|renault-t-map|volvo-fh4-(?:wiper|door|climate|body-lights|cab-io|aux|comfort)|ford-fmax-circuit|fline-board|maz-s-battery)=/);
  assert.equal(manifest['r2:'+renderKey],undefined);
  assert.deepEqual(await readMiniTechBaseIllustration(renderKey,'r1'),panels);
  assert.equal(await readMiniTechBaseIllustration(renderKey,'r2'),null);
 }
 assert.equal(keys.size,189);
 const ford=FORD_FMAX_ELECTRICAL.map(d=>manifest['r1:'+d.id][0]);
 assert.equal(new Set(ford).size,22);
 assert.equal(manifest['r1:ford-fmax-cab'],undefined,'same zone must not substitute a different circuit');
 assert.equal(miniSharedIllustrationKey(FORD_FMAX_ELECTRICAL[0].id,'r2','ford-fmax-cab'),null);
 assert.notDeepEqual(manifest['r1:ford-fmax-electrical-cab-kl30'],manifest['r1:ford-fmax-electrical-cab-kl15']);
 assert.ok(manifest['r1:actros-963-715-a5']?.length);
 const fordLineF19=FORD_FLINE_ELECTRICAL.filter(d=>d.illustratedMaterial?.path[1].split(' · ')[0]==='F19');
 assert.equal(fordLineF19.length,2);
 assert.notDeepEqual(manifest['r1:'+fordLineF19[0].id],manifest['r1:'+fordLineF19[1].id]);
 const lampKeys=new Set<string>();
 for(const card of MAZ_5440_S_LAMPS){
   const key=card.illustratedMaterial?.placementSketch;assert.ok(key,card.id);
   const panels=manifest['r1:'+key];assert.equal(panels?.length,1,card.id);
   assert.match(panels[0],/data-maz-s-lamp=/);lampKeys.add(key);
 }
 assert.equal(MAZ_5440_S_LAMPS.length,12);assert.equal(lampKeys.size,5);
 assert.equal(Object.keys(manifest).length,217);
});
