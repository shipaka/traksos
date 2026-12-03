import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMiniReferenceSnapshot } from '../src/domain/miniReferenceSnapshot.ts';
import { summarizeMiniRepairCoverage } from '../src/domain/miniRepairCoverage.ts';
const base={family:'trailer:TEST_A',format:'display_reference',code:'001',description:'Test',scope:'Test only',source:'https://example.com/ref',repair:null};
const repair={scope:'Test',location:'Sensor',checks:['Check'],measurements:['Test value'],wiring:null,originalPageReviewed:true,materials:[]};
test('coverage distinguishes missing eligible instructions from partial rows',()=>{
  const rows=[{...base,format:'display_component_only'},{...base,repair},
    {...base,code:'002'},{...base,family:'trailer:TEST_B'}];
  const snapshot=parseMiniReferenceSnapshot(Buffer.from(JSON.stringify({schema:2,publication:'research_only',rowCount:rows.length,rows})));
  const c=summarizeMiniRepairCoverage(snapshot);
  assert.equal(c.total,4);assert.equal(c.partialOrObserved,1);assert.equal(c.eligible,3);
  assert.equal(c.repair,1);assert.equal(c.missingRepair,2);assert.equal(c.measurements,1);
  assert.equal(c.missingMeasurements,2);assert.equal(c.missingWiring,3);assert.equal(c.reviewed,1);
  assert.equal(c.families.length,2);
});

test('Autocom report references are not eligible repair gaps',()=>{
  const observed={...base,family:'bulletin:DAF_XF105_AUTOCOM_EBS',format:'observed_autocom_report_code'};
  const snapshot=parseMiniReferenceSnapshot(Buffer.from(JSON.stringify({schema:2,publication:'research_only',rowCount:1,rows:[observed]})));
  const c=summarizeMiniRepairCoverage(snapshot);
  assert.equal(c.total,1);assert.equal(c.partialOrObserved,1);assert.equal(c.eligible,0);assert.equal(c.missingRepair,0);
});
