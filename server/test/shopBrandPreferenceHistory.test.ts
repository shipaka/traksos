import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {readPreferenceHistory} from '../../web/src/screens/shopBrandPreferenceView.ts';
import {brandPreferenceHistoryInput} from '../src/domain/shopBrandPreference.ts';
const path='/api/shop/brand-preferences',history=path+'/history';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');

test('strict history cursor and response reject mixed scope, leaked fields and invalid ordering',()=>{
  const cmd={category:'brakes',beforeVersion:null};
  assert.ok(brandPreferenceHistoryInput.safeParse(cmd).success);
  for(const bad of [{...cmd,userId:id(1)},{...cmd,beforeVersion:0},{...cmd,beforeVersion:'1'},{category:'brakes'}])
    assert.equal(brandPreferenceHistoryInput.safeParse(bad).success,false);
  const item={category:'brakes',version:2,brands:['A'],createdAt:'2026-12-01T12:00:00.000Z'};
  const valid={...cmd,revisions:[item],nextBeforeVersion:null};
  assert.deepEqual(readPreferenceHistory(valid,'brakes',null),valid);
  for(const bad of [{...valid,nextBeforeVersion:2},{...valid,revisions:[item,item]},
    {...valid,revisions:[{...item,requestId:id(2)}]},{...valid,revisions:[{...item,category:'engine'}]},
    {...valid,revisions:[{...item,createdAt:'not a date'}]},{...valid,revisions:[{...item,version:0}]}])
    assert.equal(readPreferenceHistory(bad,'brakes',null),null);
  assert.equal(readPreferenceHistory(valid,'brakes',2),null);
});

test('history is bounded, personal, stable across new revisions and read-only',{timeout:60000},async()=>{
  const t=await setup({shopBrandPreferenceFixtures:true});
  try{
    const a=await t.login('+79996541091'),b=await t.login('+79996541092');
    await t.app.settings.set('shop',{enabled:true},null);
    await t.db.query("insert into shop_products(category,name,price,brand,active) values('brakes','Fixture brake',100,'Fixture A',true)");
    const save=async(n:number)=>ok(await t.api('PUT',path,{category:'brakes',expectedVersion:n-1,requestId:id(n),brands:n%2?['Fixture A']:[]},a.token));
    const read=async(token:string,beforeVersion:number|null)=>ok(await t.api('POST',history,{category:'brakes',beforeVersion},token));
    for(let n=1;n<=21;n++)await save(n);
    const first=await read(a.token,null);
    assert.deepEqual(first.revisions.map((x:{version:number})=>x.version),Array.from({length:20},(_,i)=>21-i));
    assert.equal(first.nextBeforeVersion,2);
    assert.ok(readPreferenceHistory(first,'brakes',null));
    await save(22);
    const older=await read(a.token,2);
    assert.deepEqual(older.revisions.map((x:{version:number})=>x.version),[1]);
    assert.equal(older.nextBeforeVersion,null);
    assert.ok(readPreferenceHistory(older,'brakes',2));
    assert.deepEqual((await read(b.token,null)).revisions,[]);
    assert.equal((await t.api('POST',history,{category:'brakes',beforeVersion:null,userId:b.id},a.token)).status,400);
    assert.equal((await t.api('POST',history+'?x=1',{category:'brakes',beforeVersion:null},a.token)).status,400);
    assert.equal((await t.db.query('select revision from shop_brand_preference_revisions where user_id=$1',[a.id])).length,22);
    await t.app.settings.set('shop',{enabled:false},null);
    assert.equal((await t.api('POST',history,{category:'brakes',beforeVersion:null},a.token)).status,400);
  }finally{await t.close();}
});

test('history stays absent without explicit fixture opt-in',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996541093');
    await t.app.settings.set('shop',{enabled:true},null);
    assert.equal((await t.api('POST',history,{category:'brakes',beforeVersion:null},a.token)).status,404);
  }finally{await t.close();}
});
