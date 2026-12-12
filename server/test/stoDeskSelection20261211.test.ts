import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stoDeskDeliveryRows,stoSelectedRow,stoMovedSelection} from '../../web/src/screens/stoDeskSelection20261211.ts';
const volvo={id:'a',number:6006,status:'in_work'};
const scania={id:'b',number:6007,status:'ready'};
const dispute={id:'c',number:6008,status:'disputed'};
test('explicitly selected repair is not silently replaced by the first row',()=>{
  assert.equal(stoSelectedRow([volvo],'b'),undefined);
  assert.equal(stoSelectedRow([volvo],''),volvo);
  assert.equal(stoSelectedRow([volvo,scania],'b'),scania);
});
test('moved repair resolves by exact id only within fresh authorized buckets',()=>{
  const arrival={id:'d',number:6009,status:'expected'};
  const buckets={req:[],repair:[volvo],ready:[scania],done:[],expected:[arrival]};
  assert.deepEqual(stoMovedSelection(buckets,'b'),{mode:'ready',row:scania});
  assert.deepEqual(stoMovedSelection(buckets,'d'),{mode:'expected',row:arrival});
  assert.equal(stoMovedSelection(buckets,'missing'),null);
});
test('all delivery rows include disputes without mislabeling them ready',()=>{
  assert.deepEqual(stoDeskDeliveryRows([dispute],'all'),[dispute]);
  assert.deepEqual(stoDeskDeliveryRows([dispute],'ready'),[]);
  assert.deepEqual(stoDeskDeliveryRows([dispute],'disputed'),[dispute]);
});
