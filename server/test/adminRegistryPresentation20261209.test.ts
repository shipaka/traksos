import test from 'node:test';
import assert from 'node:assert/strict';
import {registryFilterKey,registryTags,validRegistryPage,validRegistryExport,registryDateError} from '../../web/src/screens/adminRegistryPresentation20261209.ts';
test('normalized filter identity ignores trim and order but not substantive changes',()=>{
  assert.equal(registryFilterKey({q:'Volvo ',role:'master'}),registryFilterKey({role:'master',q:'Volvo'}));
  assert.notEqual(registryFilterKey({q:'Volvo'}),registryFilterKey({q:'MAN'}));
  assert.ok(registryDateError('2026-12-10','2026-12-09'));
  assert.equal(registryDateError('2026-12-09','2026-12-09'),'');
});
test('tag limit applies after case-insensitive deduplication',()=>{
  assert.deepEqual(registryTags(Array(13).fill('VIP').join(', ')),{tags:['VIP'],error:''});
  assert.deepEqual(registryTags('Срочно, срочно, СРОЧНО, VIP, vip'),{tags:['Срочно','VIP'],error:''});
  assert.ok(registryTags(Array.from({length:13},(_,i)=>'tag'+i).join(',')).error);
});
test('registry page must echo requested page and size',()=>{
  const data={page:1,pageSize:30,total:31,items:[{id:'one'}]};
  assert.ok(validRegistryPage(data,1,30));
  assert.equal(validRegistryPage({...data,page:2},1,30),false);
  assert.equal(validRegistryPage({...data,items:[{id:'one'},{id:'one'}]},1,30),false);
});
test('CSV receipt count, total and truncation must agree',()=>{
  const csv='\uFEFF"ID"';
  assert.ok(validRegistryExport({csv,count:1,total:1,truncated:false}));
  assert.equal(validRegistryExport({csv,count:3,total:1,truncated:false}),false);
  assert.ok(validRegistryExport({csv,count:5000,total:5100,truncated:true}));
  assert.equal(validRegistryExport({csv,count:5001,total:5100,truncated:true}),false);
});
