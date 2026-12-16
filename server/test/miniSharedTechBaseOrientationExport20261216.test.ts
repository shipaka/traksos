import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseMiniTechBaseIllustrations,readMiniTechBaseIllustration} from '../src/domain/miniSharedTechBaseIllustration.ts';
import {IVECO_EUROCARGO_BODY} from '../src/domain/techbaseIvecoEurocargoBody.ts';
import {IVECO_STRALIS_BODY} from '../src/domain/techbaseIvecoStralisBody.ts';
import {RENAULT_T_CAB_LIGHT} from '../src/domain/techbaseRenaultCabLight.ts';
import {RENAULT_T_TRAILER} from '../src/domain/techbaseRenaultTrailer.ts';

test('approved Iveco and Renault orientations reuse exact web vectors in Mini manifest',
 {skip:process.env.QA_REQUIRE_MINI_FIGURES!=='1'},async()=>{
 const source=new URL('../generated/mini-techbase-illustrations.json',import.meta.url);
 const manifest=parseMiniTechBaseIllustrations(await readFile(source,'utf8'));
 const groups=[IVECO_EUROCARGO_BODY,IVECO_STRALIS_BODY,RENAULT_T_CAB_LIGHT,RENAULT_T_TRAILER];
 assert.deepEqual(groups.map(g=>g.length),[8,8,10,6]);
 const keys=new Set<string>();
 for(const card of groups.flat()){
  const f=card.illustratedMaterial;
  assert.ok(f?.placementSketch);
  const key=f.version+':'+f.placementSketch;
  assert.ok(!keys.has(key));keys.add(key);
  const panels=manifest[key];
  assert.equal(panels?.length,1);
  assert.match(panels[0],/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(panels[0],/data-(iveco-orientation|renault-t-map)=/);
  assert.equal(manifest['r2:'+f.placementSketch],undefined);
  assert.deepEqual(await readMiniTechBaseIllustration(f.placementSketch,'r1'),panels);
  assert.equal(await readMiniTechBaseIllustration(f.placementSketch,'r2'),null);
 }
 assert.equal(keys.size,32);
 assert.ok(manifest['r1:actros-963-715-a5']?.length);
 assert.ok(Object.keys(manifest).length<=100);
});
