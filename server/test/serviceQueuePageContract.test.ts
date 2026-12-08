import {test} from 'node:test';
import assert from 'node:assert/strict';
import {queuePath,readQueueForPath,pageCount} from '../../web/src/serviceQueuePage.ts';
const path=queuePath('/api/insurer/requests','active',2,' DAF XF ',{group:'action'});
const row={id:'a',kind:'insurance'};
const valid={items:[row],active:61,history:0,action:61,working:0,completed:0,stages:{received:61},page:2,pageSize:30};
test('queue URL retains canonical view/page/search and encodes user text',()=>{
  assert.equal(path,'/api/insurer/requests/page?view=active&page=2&q=DAF+XF&group=action');
  assert.equal(queuePath('/api/insurer/requests','active',2,'a&b',{page:'999',q:'other'}),'/api/insurer/requests/page?view=active&page=2&q=a%26b');
  assert.equal(pageCount(61,30),3);
  assert.equal(pageCount(0,30),1);
});
test('queue response refuses wrong page, size, kind, duplicate row or invalid counters',()=>{
  assert.deepEqual(readQueueForPath(valid,path),valid);
  for(const bad of [{...valid,page:1},{...valid,pageSize:100},{...valid,items:[{...row,kind:'inspection'}]},
    {...valid,items:[row,row]},{...valid,items:[null]},{...valid,items:[{id:'',kind:'insurance'}]},
    {...valid,action:60},{...valid,completed:1}])assert.equal(readQueueForPath(bad,path),null);
  assert.equal(readQueueForPath(valid,'/api/insurer/inspections/page?view=active&page=2&q='),null);
  assert.deepEqual(readQueueForPath({...valid,items:[{...row,kind:'inspection'}]},'/api/admin/vehicle-service-requests/page?view=active&page=2&q=&kind=inspection')?.items,[{...row,kind:'inspection'}]);
});
