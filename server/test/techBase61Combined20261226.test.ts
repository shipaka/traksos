import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {GAZELLE_NEXT_CARGO_REFERENCES as gaz} from '../src/domain/techbaseGazelleNextCargo.ts';
import {JOST_KKS_2020_REFERENCES as jost} from '../src/domain/techbaseJostKksReference.ts';
import {THERMOKING_ADVANCER_EMEA_REFERENCES as thermo} from '../src/domain/techbaseThermoKingAdvancer.ts';
import {CARRIER_SUPRA_HE_ST_REFERENCES as carrier} from '../src/domain/techbaseCarrierSupraHe.ts';
import {TECHBASE_CATALOG,techBaseIllustratedVersionForRoles,techBaseDtcLinkCandidates,techBaseModelReferencesForOrder} from '../src/domain/techbase.ts';
import {techBaseReaderDirectory} from '../src/domain/techBaseReaderDirectory.ts';
import {makeTechFolderDirectory} from '../src/domain/techBaseFolderRegistry.ts';
const cards=[...gaz,...jost,...thermo,...carrier], ids=new Set(cards.map(c=>c.id)), refrigerationIds=new Set([...thermo,...carrier].map(c=>c.id));
test('61 unique integrated references, Thermo King 22 and Carrier 23 component-only, no customer leakage or diagnostic/fit links',()=>{
 assert.equal(cards.length,61);assert.equal(ids.size,61);assert.equal(refrigerationIds.size,45);
 assert.equal(new Set(TECHBASE_CATALOG.map(d=>d.id)).size,TECHBASE_CATALOG.length);
 const docs=techBaseReaderDirectory(['master'],'master');assert.equal(docs.filter(d=>ids.has(d.id)).length,61);
 const placements=makeTechFolderDirectory(docs).placements.filter(p=>ids.has(p.ref.id));assert.equal(placements.length,4);assert.ok(placements.every(p=>p.brand==='gaz'));
 assert.ok(!techBaseDtcLinkCandidates(['master'],'master').some(c=>ids.has(c.doc.id)));
 for(const c of [...thermo,...carrier]){assert.equal(c.vehicleMake,null);assert.equal(c.kind,'component');assert.equal(c.applicability,'component');assert.ok(c.models.length>0);assert.equal(c.catalogFolder,undefined);assert.equal(c.modelYearFrom,undefined);assert.equal(c.modelYearTo,undefined);assert.equal(c.illustratedMaterial?.part,undefined);assert.equal(c.illustratedMaterial?.relatedDtc,undefined);assert.equal(c.illustratedMaterial?.orderReferenceServices,undefined);}
 for(const make of ['Thermo King','Carrier Transicold','Scania','ГАЗ'])for(const model of ['A-500 Spectrum','A-500','Supra HE 6','Supra HE 13 Silent','G','ГАЗель NEXT'])for(const service of ['electrician','air','mechanic'])assert.ok(!techBaseModelReferencesForOrder(make,model,2023,service).some(d=>refrigerationIds.has(d.id)));
 for(const c of cards){assert.ok(techBaseIllustratedVersionForRoles(['master'],'master',c.id,'r1'));assert.equal(techBaseIllustratedVersionForRoles(['master'],'master',c.id,'r2'),null);for(const role of ['client','driver','insurer'])assert.equal(techBaseIllustratedVersionForRoles([role],'master',c.id,'r1'),null);}
 assert.ok(!techBaseReaderDirectory(['master'],'driver').some(d=>ids.has(d.id)));
});
test('61 real catalog reader r1 references validate and render via actual React SSR',{timeout:90000},async()=>{
 const root=fileURLToPath(new URL('../..',import.meta.url));const temp=await mkdtemp(join(tmpdir(),'techbase-61-contract-'));
 try{
 const bundle=await build({stdin:{resolveDir:root,sourcefile:'tb61-contract.ts',loader:'ts',contents:`
 import assert from 'node:assert/strict';import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';
 import {validIllustratedMaterial,TechMaterialFigure} from './web/src/screens/techMaterialFigure.tsx';
 import {readMaterialStructure,readMaterialParameters} from './web/src/screens/techMaterialStructure20261215.ts';
 import {techBaseIllustratedVersionForRoles} from './server/src/domain/techbase.ts';
 import {GAZELLE_NEXT_CARGO_REFERENCES as gaz} from './server/src/domain/techbaseGazelleNextCargo.ts';
 import {JOST_KKS_2020_REFERENCES as jost} from './server/src/domain/techbaseJostKksReference.ts';
 import {THERMOKING_ADVANCER_EMEA_REFERENCES as thermo} from './server/src/domain/techbaseThermoKingAdvancer.ts';
 import {CARRIER_SUPRA_HE_ST_REFERENCES as carrier} from './server/src/domain/techbaseCarrierSupraHe.ts';
 export function verify(){let count=0,parameters=0;for(const c of [...gaz,...jost,...thermo,...carrier]){const d=techBaseIllustratedVersionForRoles(['master'],'master',c.id,'r1');assert.ok(d);const m=d.illustratedMaterial;assert.ok(validIllustratedMaterial(m),d.id);assert.ok(readMaterialStructure(d.materialStructure,m.version),d.id);const rows=readMaterialParameters(d.materialParameters,m.version);assert.deepEqual(rows,d.materialParameters?.rows??[]);parameters+=rows.length;const html=renderToStaticMarkup(createElement(TechMaterialFigure,{material:m}));assert.match(html,/tech-material-notes/);assert.ok(html.includes('Маршрут по схеме'));count++;}return {count,parameters};}
 `},bundle:true,jsx:'automatic',platform:'node',format:'cjs',write:false,logLevel:'silent'});const f=join(temp,'bundle.cjs');await writeFile(f,bundle.outputFiles[0].contents);const compiled=createRequire(import.meta.url)(f);assert.deepEqual(compiled.verify(),{count:61,parameters:2});
 }finally{await rm(temp,{recursive:true,force:true})}
});
