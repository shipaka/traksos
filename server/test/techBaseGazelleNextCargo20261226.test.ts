import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {GAZELLE_NEXT_CARGO_MODEL as model,GAZELLE_NEXT_CARGO_REFERENCES as cards} from '../src/domain/techbaseGazelleNextCargo.ts';

test('four civil cargo references, exact document, no extrapolated years or route/code/part data',()=>{
 assert.equal(cards.length,4);assert.equal(new Set(cards.map(d=>d.id)).size,4);
 assert.deepEqual(cards.map(d=>d.url?.split('#page=')[1]),['189','190','196','29']);
 for(const d of cards){
  assert.equal(d.kind,'truck');assert.equal(d.vehicleMake,'ГАЗ');assert.deepEqual(d.models,[model]);assert.equal(d.audience,'master');assert.equal(d.applicability,'model');
  assert.match(d.source,/A21R22-3902010 РЭ, изд\. 15 \(2023\)/);assert.match(d.url!,/^https:\/\/azgaz\.ru\/upload\/iblock\//);
  assert.equal(d.modelYearFrom,undefined);assert.equal(d.modelYearTo,undefined);assert.match(d.warning,/Пассажирские исполнения исключены/);
  assert.equal(d.catalogFolder?.series,'gazelle-next-platform-isf28');assert.equal(d.materialDiagnosticKey,undefined);assert.equal(d.catalogLiteralCode,undefined);
  assert.equal(d.illustratedMaterial?.relatedDtc,undefined);assert.equal(d.illustratedMaterial?.part,undefined);assert.equal(d.illustratedMaterial?.placementSketch,undefined);assert.equal(d.illustratedMaterial?.orderReferenceServices,undefined);
  assert.equal(d.materialPneumaticPorts,undefined);assert.equal(d.materialStructure?.coverage.diagram,'functional');
  assert.ok(d.illustratedMaterial?.path.every(s=>s.trim()&&s.length<=38));
 }
 assert.deepEqual(cards.flatMap(d=>d.materialParameters?.rows.map(r=>[r.label,r.value,r.unit])??[]),[['F3 · номинал защиты','20','А'],['F6 · номинал защиты','25','А']]);
 assert.ok(cards.flatMap(d=>d.materialParameters?.rows??[]).every(r=>r.condition.includes('платформа + ISF2.8')));
});

test('original cards pass the real web validation and SSR fixture (not catalog runtime activation)',{timeout:90000},async()=>{
 const root=fileURLToPath(new URL('../..',import.meta.url));const temp=await mkdtemp(join(tmpdir(),'techbase-gazelle-contract-'));
 try{
  const bundle=await build({stdin:{resolveDir:root,sourcefile:'gazelle-contract.ts',loader:'ts',contents:`
   import assert from 'node:assert/strict';import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';
   import {validIllustratedMaterial,TechMaterialFigure} from './web/src/screens/techMaterialFigure.tsx';
   import {readMaterialStructure,readMaterialParameters} from './web/src/screens/techMaterialStructure20261215.ts';
   import {GAZELLE_NEXT_CARGO_REFERENCES as cards} from './server/src/domain/techbaseGazelleNextCargo.ts';
   export function verify(){let parameters=0;for(const d of cards){
    const m=d.illustratedMaterial;assert.ok(validIllustratedMaterial(m),d.id);assert.ok(readMaterialStructure(d.materialStructure,m.version),d.id);
    const rows=readMaterialParameters(d.materialParameters,m.version);assert.deepEqual(rows,d.materialParameters?.rows??[]);parameters+=rows.length;
    const html=renderToStaticMarkup(createElement(TechMaterialFigure,{material:m}));assert.match(html,/tech-material-notes/);assert.ok(html.includes('Маршрут по схеме'));
   }return {count:cards.length,parameters};}
  `},bundle:true,jsx:'automatic',platform:'node',format:'cjs',write:false,logLevel:'silent'});
  const f=join(temp,'bundle.cjs');await writeFile(f,bundle.outputFiles[0].contents);const compiled=createRequire(import.meta.url)(f);assert.deepEqual(compiled.verify(),{count:4,parameters:2});
 }finally{await rm(temp,{recursive:true,force:true})}
});
