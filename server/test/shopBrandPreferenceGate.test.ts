import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable,Db} from '../src/db/index.ts';
import {HttpError,type AuthUser} from '../src/http/router.ts';
import {assertShopBrandPreferenceGate} from '../src/services/shopBrandPreferenceGate.ts';
import {ShopBrandPreferences} from '../src/services/shopBrandPreferences.ts';

const fixture={NODE_ENV:'test',TRAKSOS_SHOP_FIXTURES:'1'};
const closed=(e:unknown)=>e instanceof HttpError&&e.status===400;
function fake(value:unknown,seen:string[]):Queryable{
  return {
    async query(){throw Error('unexpected query');},
    async one<T>(sql:string){seen.push(sql);return value as T|null;},
  };
}
test('transaction gate requires explicit fixture and strict stored boolean',async()=>{
  for(const env of [{NODE_ENV:'production',TRAKSOS_SHOP_FIXTURES:'1'},{NODE_ENV:'test'}]){
    const seen:string[]=[];
    await assert.rejects(assertShopBrandPreferenceGate(fake({value:{enabled:true}},seen),env),closed);
    assert.deepEqual(seen,[]);
  }
  for(const value of [null,{value:null},{value:[]},{value:{enabled:'true'}},{value:{enabled:false}},{value:{}}]){
    const seen:string[]=[];
    await assert.rejects(assertShopBrandPreferenceGate(fake(value,seen),fixture),closed);
    assert.equal(seen.length,1);
    assert.match(seen[0],/where key='shop' for share$/);
  }
  const seen:string[]=[];
  await assertShopBrandPreferenceGate(fake({value:{enabled:true}},seen),fixture);
  assert.equal(seen.length,1);
});
test('all four personal operations check transactional gate before account or catalog access',async()=>{
  const seen:string[]=[];
  const q=fake({value:{enabled:false}},seen);
  const db={driver:'pg',tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  const s=new ShopBrandPreferences(db,tx=>assertShopBrandPreferenceGate(tx,fixture));
  const actor=null as AuthUser|null;
  const body={category:'brakes',expectedVersion:0,requestId:'10000000-0000-4000-8000-000000000001',brands:[]};
  await assert.rejects(s.read(actor,undefined,'brakes'),closed);
  await assert.rejects(s.change(actor,undefined,body),closed);
  await assert.rejects(s.choices(actor,undefined,{category:'brakes',query:'',page:0}),closed);
  assert.equal(seen.length,3);
  // Browse first selects repeatable-read isolation; use a transaction fake that
  // permits only that statement, then demands the same row lock before anything else.
  const browseSeen:string[]=[];
  const bq=fake({value:{enabled:false}},browseSeen);
  bq.query=async<T>(sql:string)=>{assert.equal(sql,'set transaction isolation level repeatable read');return [] as T[];};
  const bdb={driver:'pg',tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(bq)} as Db;
  const bs=new ShopBrandPreferences(bdb,tx=>assertShopBrandPreferenceGate(tx,fixture));
  await assert.rejects(bs.browse(actor,undefined,{category:'brakes',preferenceVersion:0,productPage:0,referencePage:0},
    null as never,null as never,async()=>true),closed);
  assert.equal(browseSeen.length,1);
});
