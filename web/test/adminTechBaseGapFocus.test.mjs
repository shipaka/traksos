import { test } from 'node:test';
import assert from 'node:assert/strict';
import { focusMaterialGaps,materialGapService } from '../src/screens/adminTechBaseGapFocus.ts';

const row=(brand,model,year,service)=>({brand,model,year,service});
test('sorts by unique work directions, not retries, aliases or other years',()=>{
 const single=row('ford','f-max',2020,'electric');
 const older=row('mercedes','actros',2012,'hydraulics');
 const multiple=[
  row('mercedes','actros',2013,'air'),row('mercedes','actros',2013,'air'),
  row('mercedes','actros',2013,'pneumatic'),row('mercedes','actros',2013,'electric'),
 ];
 const original=[single,older,...multiple];
 const focus=focusMaterialGaps(original,'','coverage');
 assert.deepEqual(focus.visible,[...multiple,single,older]);
 assert.equal(focus.count(multiple[0]),2);
 assert.equal(focus.count(older),1);
 assert.deepEqual(focusMaterialGaps(original,'','catalog').visible,original);
 assert.equal(original[0],single);
});
test('filters by work direction while keeping counts across all directions in the fetched page',()=>{
 const pneumatic=row('mercedes','actros',2013,'pneumatic');
 const air=row('mercedes','actros',2013,'air');
 const rows=[pneumatic,air,row('mercedes','actros',2013,'diag')];
 const focus=focusMaterialGaps(rows,'Пневматика','coverage');
 assert.deepEqual(focus.visible,[pneumatic,air]);
 assert.deepEqual(focus.options,['Диагностика','Пневматика']);
 assert.equal(focus.count(air),2);
 assert.deepEqual(focusMaterialGaps(rows,'Электрика','catalog').visible,[]);
 assert.equal(materialGapService('future_service'),'future_service');
});
