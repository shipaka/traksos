import {test} from 'node:test';
import assert from 'node:assert/strict';
import {archiveReturnKey,readArchiveReturn,archiveReturnY,archiveEntryKey,readArchiveEntry,readArchiveTabReturn,writeArchiveTabReturn} from '../../web/src/screens/clientArchiveReturn20261211.ts';
const entry={account:'owner',href:'#/order/123',top:140,y:900};
test('archive return is scoped to the history entry and current account',()=>{
  const state={[archiveReturnKey]:entry,unrelated:true};
  assert.deepEqual(readArchiveReturn(state,'owner'),entry);
  assert.equal(readArchiveReturn(state,'driver'),null);
  assert.equal(readArchiveReturn(state,'guest'),null);
  assert.equal(readArchiveReturn(null,'owner'),null);
  for(const invalid of [{...entry,href:'#/admin'},{...entry,y:-1},{...entry,top:Infinity}]){
    assert.equal(readArchiveReturn({[archiveReturnKey]:invalid},'owner'),null);
  }
  assert.deepEqual(readArchiveReturn({[archiveReturnKey]:{...entry,href:'#/booking/123'}},'owner'),{...entry,href:'#/booking/123'});
});
test('archive return preserves relative anchor after a changed list and falls back to scroll position',()=>{
  assert.equal(archiveReturnY(entry,0,1240),1100);
  assert.equal(archiveReturnY(entry,300,840),1000);
  assert.equal(archiveReturnY(entry,0,null),900);
  assert.equal(archiveReturnY(entry,0,10),0);
});

test('reload metadata may contain a scroll position without a visible order link',()=>{
  const saved={...entry,href:null,top:0};
  assert.deepEqual(readArchiveReturn({[archiveReturnKey]:saved},'owner'),saved);
  assert.equal(archiveReturnY(saved,0,null),900);
});

const token=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const mapStore=()=>{let value:string|null=null;return {getItem:()=>value,setItem:(_:string,v:string)=>{value=v;}};};
test('tab reload prefers the latest position for the same entry and never crosses accounts',()=>{
  const store=mapStore(),id=token(1);
  assert.equal(readArchiveEntry({[archiveEntryKey]:id}),id);
  assert.equal(readArchiveEntry({[archiveEntryKey]:'broken'}),null);
  writeArchiveTabReturn(store,id,entry);
  writeArchiveTabReturn(store,id,{...entry,y:1050});
  assert.equal(readArchiveTabReturn(store,id,'owner')?.y,1050);
  assert.equal(readArchiveTabReturn(store,id,'driver'),null);
  assert.equal(readArchiveTabReturn(store,token(2),'owner'),null);
});
test('archive tab cache has 12 entries and falls back when storage is denied',()=>{
  const store=mapStore();
  for(let n=0;n<16;n++)writeArchiveTabReturn(store,token(n),{...entry,y:n});
  assert.equal(readArchiveTabReturn(store,token(0),'owner'),null);
  assert.deepEqual(readArchiveTabReturn(store,token(15),'owner'),{...entry,y:15});
  const denied={getItem(){throw Error('disabled');},setItem(){throw Error('disabled');}};
  assert.doesNotThrow(()=>writeArchiveTabReturn(denied,token(1),entry));
  assert.equal(readArchiveTabReturn(denied,token(1),'owner'),null);
});
