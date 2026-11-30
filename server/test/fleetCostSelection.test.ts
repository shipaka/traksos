import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildFleetCostSelection,fleetCostSelectionScope} from '../../web/src/screens/fleetCostSelection.ts';

const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
const windows=[{from:'2026-10-01',toExclusive:'2026-10-08'},{from:'2026-11-01',toExclusive:'2026-11-08'}];
test('selection preserves explicit ordered garage membership and exact dates',()=>{
  const result=buildFleetCostSelection([b,a],[a,b],windows);
  assert.deepEqual(result,{vehicleIds:[b,a],periods:windows});
  assert.notEqual(result?.periods[0],windows[0]);
  assert.equal(buildFleetCostSelection([a,b],[a],windows),null);
  assert.equal(buildFleetCostSelection([a,a],[a],windows),null);
  assert.equal(buildFleetCostSelection([], [a],windows),null);
  assert.equal(buildFleetCostSelection(['bad'],['bad'],windows),null);
});
test('selection rejects invalid, unequal, reversed and overlapping calendar periods',()=>{
  for(const candidate of [
    [{from:'2026-02-30',toExclusive:'2026-03-07'},windows[1]],
    [windows[0],{...windows[1],toExclusive:'2026-11-09'}],
    [windows[1],windows[0]],
    [windows[0],{from:'2026-10-07',toExclusive:'2026-10-14'}],
    [{from:'2024-01-01',toExclusive:'2025-01-02'},{from:'2025-01-02',toExclusive:'2026-01-04'}]
  ])assert.equal(buildFleetCostSelection([a],[a],candidate),null);
  assert.ok(buildFleetCostSelection([a],[a],[windows[0],{from:'2026-10-08',toExclusive:'2026-10-15'}]));
});
test('scope changes on session or garage membership, not presentation order',()=>{
  const options=[{id:a,label:'A'},{id:b,label:'B'}];
  assert.equal(fleetCostSelectionScope('x',options),fleetCostSelectionScope('x',[...options].reverse()));
  assert.notEqual(fleetCostSelectionScope('x',options),fleetCostSelectionScope('y',options));
  assert.notEqual(fleetCostSelectionScope('x',options),fleetCostSelectionScope('x',[options[0]]));
});
