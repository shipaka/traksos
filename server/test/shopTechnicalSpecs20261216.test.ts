import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('structured facts never imply VIN compatibility and stale edits cannot restore them',{timeout:60000},async()=>{
 const t=await setup();
 try{
  const admin=await t.login('+79990000001'),buyer=await t.login('+79996663948');
  const p=ok(await t.api('POST','/api/admin/shop/products',{category:'light',name:'Учебный фонарь',brand:'TEST',article:'L-1',price:100000,stock:5},admin.token));
  const path='/api/admin/shop/products/'+p.id+'/technical-specs',publicPath='/api/shop/products/'+p.id+'/technical-specs';
  const read=async()=>ok(await t.api('GET',path,undefined,admin.token)).item;
  const save=(value:unknown,token=admin.token)=>t.api('PUT',path,value,token);
  const pub=async()=>ok(await t.api('GET',publicPath,undefined,buyer.token));
  // The legacy create flow inserts the product, then separately applies
  // brand/article in the same transaction. The identity trigger creates a
  // legitimate empty revision even though no facts have been reviewed.
  const initial=await read();
  assert.match(initial.revision,/^[0-9a-f-]{36}$/);
  assert.equal(initial.attributes,null);
  assert.equal(initial.sourceNote,null);
  const unnamed=ok(await t.api('POST','/api/admin/shop/products',{category:'light',name:'Учебный без артикула',price:100000},admin.token));
  assert.equal(ok(await t.api('GET','/api/admin/shop/products/'+unnamed.id+'/technical-specs',undefined,admin.token)).item,null);
  assert.equal((await pub()).enabled,false);
  ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
  assert.equal((await pub()).attributes,null);
  const attributes={voltages:[24],contactCount:4,connection:'connector',connectorType:'Учебный разъём',side:'right',lengthMm:300,
    includedItems:['Крепление'],excludedItems:['Ответный разъём'],matingConnector:'Учебная ответная часть'};
  const body={expectedRevision:initial.revision,attributes,sourceNote:'Внутренний учебный документ'};
  assert.equal((await save(body,buyer.token)).status,403);
  assert.equal((await t.api('GET',path,undefined,buyer.token)).status,403);
  assert.equal((await save({...body,attributes:{contactCount:0}})).status,400);
  assert.equal((await save({...body,attributes:{voltages:[24,24]}})).status,400);
  assert.equal((await save({...body,attributes:{includedItems:['Крепление'],excludedItems:['крепление']}})).status,400);
  assert.equal((await save({...body,sourceNote:'  '})).status,400);
  assert.equal((await save({...body,expectedRevision:null})).status,409);
  assert.equal((await pub()).attributes,null);
  assert.equal((await read()).revision,initial.revision);
  const created=ok(await save(body)).item;
  assert.notEqual(created.revision,initial.revision);
  assert.ok(created.revision);
  assert.equal((await save(body)).status,409);
  const visible=await pub();
  assert.deepEqual(visible.attributes,attributes);
  assert.equal(visible.compatibilityConfirmed,false);
  assert.equal('sourceNote' in visible,false);
  assert.equal('revision' in visible,false);
  assert.equal('widthMm' in visible.attributes,false);
  ok(await t.api('PUT','/api/admin/shop/products/'+p.id,{price:110000,stock:4},admin.token));
  assert.equal((await read()).revision,created.revision);
  const cleared=ok(await save({expectedRevision:created.revision,attributes:null,sourceNote:'Снято до повторной сверки'})).item;
  assert.notEqual(cleared.revision,created.revision);
  assert.equal((await pub()).attributes,null);
  ok(await t.api('PUT','/api/admin/shop/products/'+p.id,{article:'L-2'},admin.token));
  const revised=await read();
  assert.notEqual(revised.revision,cleared.revision);
  assert.equal(revised.attributes,null);
  assert.equal((await save({...body,expectedRevision:cleared.revision})).status,409);
  const fresh=ok(await save({...body,expectedRevision:revised.revision})).item;
  assert.deepEqual(fresh.attributes,attributes);
  ok(await t.api('DELETE','/api/admin/shop/products/'+p.id,undefined,admin.token));
  assert.equal((await t.api('GET',publicPath,undefined,buyer.token)).status,404);
 }finally{await t.close();}
});
