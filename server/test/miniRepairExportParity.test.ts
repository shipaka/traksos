import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMiniReferenceSnapshot } from '../src/domain/miniReferenceSnapshot.ts';
import { checkMiniRepairExportParity } from '../src/domain/miniRepairExportParity.ts';
const base={family:'trailer:TEST_A',format:'display_reference',code:'001',description:'Test',scope:'Test only',source:'https://example.com/ref'};
const repair={scope:'Test',location:'Sensor',checks:['Check'],measurements:[],wiring:null,originalPageReviewed:false,materials:[]};
function snapshot(schema:1|2,rows:unknown[]){
  return parseMiniReferenceSnapshot(Buffer.from(JSON.stringify({schema,publication:'research_only',rowCount:rows.length,rows})));
}
test('repair metadata may be added without modifying underlying reference records',()=>{
  const a=snapshot(1,[base]),b=snapshot(2,[{...base,repair}]);
  assert.equal(checkMiniRepairExportParity(a,b).repairRows,1);
  assert.equal(checkMiniRepairExportParity(a,b).baseRecordsIdentical,true);
});
test('reject identity, source, scope and description drift or wrong versions',()=>{
  const a=snapshot(1,[base]);
  for(const changed of [{code:'1'},{family:'trailer:TEST_B'},{format:'blink'},{description:'Different'},{source:'https://example.com/new'},{scope:'Other edition'}]){
    assert.throws(()=>checkMiniRepairExportParity(a,snapshot(2,[{...base,...changed,repair:null}])),/base mismatch/);
  }
  assert.throws(()=>checkMiniRepairExportParity(a,snapshot(2,[{...base,repair:null},{...base,code:'002',repair:null}])),/counts differ/);
  assert.throws(()=>checkMiniRepairExportParity(a,a),/schemas/);
});
