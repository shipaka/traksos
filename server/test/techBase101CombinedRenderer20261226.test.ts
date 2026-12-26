import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {build} from 'esbuild';

// Use the real web parser and JSX renderer, not a copied length rule or
// fabricated markup. esbuild compiles JSX for this test without adding a JSX
// requirement to the server's ordinary TypeScript compiler configuration.
test('all 101 Foton, Scania, Hendrickson, SAF and BPW r1 materials pass real web reader validation and SSR',{timeout:90000},async()=>{
 const root=fileURLToPath(new URL('../..',import.meta.url));
 const temp=await mkdtemp(join(tmpdir(),'techbase-frontend-contract-'));
 try{
  const bundle=await build({stdin:{resolveDir:root,sourcefile:'techbase-frontend-contract.ts',loader:'ts',contents:`
   import assert from 'node:assert/strict';
   import {createElement} from 'react';
   import {renderToStaticMarkup} from 'react-dom/server';
   import {validIllustratedMaterial,TechMaterialFigure} from './web/src/screens/techMaterialFigure.tsx';
   import {readMaterialStructure,readMaterialParameters} from './web/src/screens/techMaterialStructure20261215.ts';
   import {techBaseIllustratedVersionForRoles} from './server/src/domain/techbase.ts';
   import {techBaseReaderDirectory} from './server/src/domain/techBaseReaderDirectory.ts';
   import {FOTON_AUMARK_RU_MATERIALS} from './server/src/domain/techbaseFotonAumarkRu.ts';
   import {SCANIA_BB_MATERIALS} from './server/src/domain/techbaseScaniaBodybuilder.ts';
   import {HENDRICKSON_TRAILER_SUSPENSION} from './server/src/domain/techbaseHendricksonTrailerSuspension.ts';
   import {SAF_TIRE_PILOT_IQ} from './server/src/domain/techbaseSafTirePilotIq.ts';
   import {BPW_AIRSAVE_DIAGNOSTICS} from './server/src/domain/techbaseBpwAirSaveDiagnostics.ts';
   import {TECHBASE_CATALOG,techBaseDirectoryForRoles} from './server/src/domain/techbase.ts';
   import {makeTechFolderDirectory} from './server/src/domain/techBaseFolderRegistry.ts';
   export function verify(){
    const cards=[...FOTON_AUMARK_RU_MATERIALS,...SCANIA_BB_MATERIALS,...HENDRICKSON_TRAILER_SUSPENSION,...SAF_TIRE_PILOT_IQ,...BPW_AIRSAVE_DIAGNOSTICS];
    assert.equal(new Set(TECHBASE_CATALOG.map(d=>d.id)).size,TECHBASE_CATALOG.length);
    assert.equal(new Set(cards.map(d=>d.id)).size,101);
    const ids=new Set(cards.map(d=>d.id));
    const directory=techBaseReaderDirectory(['master'],'master').filter(d=>ids.has(d.id));
    assert.equal(directory.length,101);
    const placements=makeTechFolderDirectory(techBaseDirectoryForRoles(['master'],'master')).placements.filter(p=>ids.has(p.ref.id));
    assert.equal(placements.length,157);
    assert.equal(new Set(placements.map(p=>p.brand+'/'+p.series+'/'+p.ref.id)).size,157);
    assert.equal(placements.filter(p=>p.brand==='foton').length,118);
    assert.equal(placements.filter(p=>p.brand==='scania').length,39);
    assert.ok(!placements.some(p=>/^(hendrickson-|saf-tire-pilot-iq-|bpw-airsave-diag-)/.test(p.ref.id))); 
    assert.ok(directory.every(d=>!('catalogOnly' in d)&&!('url' in d)));
    assert.ok(!techBaseReaderDirectory(['client'],'driver').some(d=>ids.has(d.id)));
    let count=0,parameters=0;
    for(const source of cards){
     const d=techBaseIllustratedVersionForRoles(['master'],'master',source.id,'r1');
     assert.ok(d,source.id);
     assert.ok(validIllustratedMaterial(d.illustratedMaterial),source.id+' rejected by actual web parser');
     assert.ok(readMaterialStructure(d.materialStructure,d.version),source.id+' rejected structure');
     const rows=readMaterialParameters(d.materialParameters,d.version);
     assert.deepEqual(rows,d.materialParameters?.rows??[],source.id+' rejected parameters');
     assert.equal(d.illustratedMaterial.placementSketch,undefined);
     const markup=renderToStaticMarkup(createElement(TechMaterialFigure,{material:d.illustratedMaterial}));
     assert.match(markup,/tech-material-notes/,source.id);
     assert.match(markup,/TRAKSOS · ТЕХБАЗА/,source.id);
     assert.ok(markup.includes('Маршрут по схеме'),source.id);
     count++;parameters+=rows.length;
    }
    return {count,parameters};
   }
  `},bundle:true,jsx:'automatic',platform:'node',format:'cjs',write:false,logLevel:'silent'});
  const file=join(temp,'bundle.cjs');
  await writeFile(file,bundle.outputFiles[0].contents);
  const compiled=createRequire(import.meta.url)(file) as {verify:()=>{count:number;parameters:number}};
  const result=compiled.verify(); assert.equal(result.count,101); assert.equal(result.parameters,79); console.log(JSON.stringify(result));
 }finally{await rm(temp,{recursive:true,force:true})}
});
