import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {GAZELLE_NEXT_CARGO_REFERENCES as gaz,GAZELLE_NEXT_CARGO_MODEL as gazModel} from '../src/domain/techbaseGazelleNextCargo.ts';
import {JOST_KKS_2020_REFERENCES as jost,JOST_KKS_2020_MODEL as kksModel} from '../src/domain/techbaseJostKksReference.ts';
import {TECHBASE_CATALOG,techBaseIllustratedVersionForRoles,techBaseDtcLinkCandidates,techBaseModelReferencesForOrder} from '../src/domain/techbase.ts';
import {techBaseReaderDirectory} from '../src/domain/techBaseReaderDirectory.ts';
import {makeTechFolderDirectory} from '../src/domain/techBaseFolderRegistry.ts';
const cards=[...gaz,...jost],ids=new Set(cards.map(d=>d.id));
test('16 distinct refs, 4 exact civil cargo folder placements, component-only KKS and no inferred relations',()=>{
 assert.equal(gaz.length,4);assert.equal(jost.length,12);assert.equal(ids.size,16);assert.equal(new Set(TECHBASE_CATALOG.map(d=>d.id)).size,TECHBASE_CATALOG.length);
 const docs=techBaseReaderDirectory(['master'],'master');assert.equal(docs.filter(d=>ids.has(d.id)).length,16);
 const placements=makeTechFolderDirectory(docs).placements.filter(p=>ids.has(p.ref.id));assert.equal(placements.length,4);
 assert.ok(placements.every(p=>p.brand==='gaz'&&p.series==='gazelle-next-platform-isf28'&&p.channel==='checks'&&!p.yearFrom&&!p.yearTo));
 assert.ok(!techBaseDtcLinkCandidates(['master'],'master').some(c=>ids.has(c.doc.id)));
 assert.ok(!techBaseModelReferencesForOrder('ГАЗ',gazModel,2023,'electrician').some(c=>ids.has(c.id)));
 for(const c of cards){
  assert.ok(techBaseIllustratedVersionForRoles(['master'],'master',c.id,'r1'));assert.equal(techBaseIllustratedVersionForRoles(['master'],'master',c.id,'r2'),null);
  for(const role of ['client','driver','insurer'])assert.equal(techBaseIllustratedVersionForRoles([role],'master',c.id,'r1'),null);
  assert.equal(c.materialDiagnosticKey,undefined);assert.equal(c.catalogLiteralCode,undefined);assert.equal(c.illustratedMaterial?.part,undefined);assert.equal(c.illustratedMaterial?.relatedDtc,undefined);assert.equal(c.illustratedMaterial?.orderReferenceServices,undefined);
 }
 assert.ok(!techBaseReaderDirectory(['master'],'driver').some(d=>ids.has(d.id)));
 for(const c of jost){assert.equal(c.kind,'component');assert.equal(c.componentMake,'JOST');assert.equal(c.vehicleMake,null);assert.deepEqual(c.models,[kksModel]);assert.equal(c.applicability,'component');assert.match(c.source,/MUB 007 002 M01 REV-- \(11\/2020\)/);assert.equal(c.modelYearFrom,undefined);assert.equal(c.modelYearTo,undefined);assert.equal(c.catalogFolder,undefined);assert.equal(c.materialParameters,undefined);assert.equal(c.illustratedMaterial?.placementSketch,undefined);assert.match(c.warning,/KKS-U 2023, KKS42 2026/);}
 assert.deepEqual(jost.map(d=>Number(d.url?.split('#page=')[1])),[146,147,148,148,149,150,150,150,153,153,153,145]);
});
test('16 integrated exact r1 refs pass real web schema and SSR',{timeout:90000},async()=>{
 const root=fileURLToPath(new URL('../..',import.meta.url));const temp=await mkdtemp(join(tmpdir(),'techbase-gaz-jost-contract-'));
 try{
 const bundle=await build({stdin:{resolveDir:root,sourcefile:'gaz-jost-contract.ts',loader:'ts',contents:`
 import assert from 'node:assert/strict';import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';
 import {validIllustratedMaterial,TechMaterialFigure} from './web/src/screens/techMaterialFigure.tsx';
 import {readMaterialStructure,readMaterialParameters} from './web/src/screens/techMaterialStructure20261215.ts';
 import {techBaseIllustratedVersionForRoles} from './server/src/domain/techbase.ts';
 import {GAZELLE_NEXT_CARGO_REFERENCES as gaz} from './server/src/domain/techbaseGazelleNextCargo.ts';
 import {JOST_KKS_2020_REFERENCES as jost} from './server/src/domain/techbaseJostKksReference.ts';
 export function verify(){let count=0,parameters=0;for(const c of [...gaz,...jost]){const d=techBaseIllustratedVersionForRoles(['master'],'master',c.id,'r1');assert.ok(d);const m=d.illustratedMaterial;assert.ok(validIllustratedMaterial(m),d.id);assert.ok(readMaterialStructure(d.materialStructure,m.version),d.id);const rows=readMaterialParameters(d.materialParameters,m.version);assert.deepEqual(rows,d.materialParameters?.rows??[]);parameters+=rows.length;const html=renderToStaticMarkup(createElement(TechMaterialFigure,{material:m}));assert.match(html,/tech-material-notes/);assert.ok(html.includes('Маршрут по схеме'));count++;}return {count,parameters};}
 `},bundle:true,jsx:'automatic',platform:'node',format:'cjs',write:false,logLevel:'silent'});const f=join(temp,'bundle.cjs');await writeFile(f,bundle.outputFiles[0].contents);const compiled=createRequire(import.meta.url)(f);assert.deepEqual(compiled.verify(),{count:16,parameters:2});
 }finally{await rm(temp,{recursive:true,force:true})}
});
