import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeNotificationPage} from '../../web/src/notificationPage.ts';
const item={id:5,kind:'order',title:'Заявка',body:'Текст',created_at:'2026-01-01T00:00:00Z',read_at:null,data:{orderId:'a0000000-0000-4000-8000-000000000001',extra:'ignore'}};
test('notification decoder preserves safe link and cursor only',()=>{
 const d=decodeNotificationPage({unread:1,items:[item],nextBefore:5},6);
 assert.equal(d.items[0].data?.orderId,item.data.orderId);
 assert.equal('extra' in d.items[0].data!,false);
 assert.equal(d.nextBefore,5);
});
test('notification decoder rejects unordered, duplicate, foreign cursor and impossible unread counts',()=>{
 for(const bad of [{unread:0,items:[item],nextBefore:null},{unread:2,items:[item,item],nextBefore:null},
  {unread:1,items:[item],nextBefore:4},{unread:1,items:[{...item,id:6}],nextBefore:null},
  {unread:1,items:[{...item,created_at:'invalid'}],nextBefore:null}]){
  assert.throws(()=>decodeNotificationPage(bad,6));
 }
});
test('notification decoder strips unsafe route target and permits empty old page',()=>{
 const d=decodeNotificationPage({unread:1,items:[{...item,data:{orderId:'../../profile'}}],nextBefore:null},null);
 assert.equal(d.items[0].data?.orderId,undefined);
 assert.deepEqual(decodeNotificationPage({unread:1,items:[],nextBefore:null},1).items,[]);
});
