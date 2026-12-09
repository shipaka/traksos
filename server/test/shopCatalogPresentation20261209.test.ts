import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyCatalogBatch,lastCatalogPage,catalogCategoryHint } from '../../web/src/shopCatalogPresentation20261209.ts';
test('reference import requires exact batch count, mode and unpublished result',()=>{
  const ok={dryRun:true,processed:2,newRows:1,existingRows:1,published:0};
  assert.equal(verifyCatalogBatch(ok,2,true),true);
  for(const bad of [{processed:1},{dryRun:false},{newRows:0},{existingRows:-1,newRows:3},{published:1},{newRows:'1'},{newRows:1.5}]) {
    assert.equal(verifyCatalogBatch({...ok,...bad},2,true),false);
  }
  assert.equal(verifyCatalogBatch({...ok,dryRun:false},2,false),true);
  assert.equal(verifyCatalogBatch(null,2,true),false);
});
test('moderation page is clamped after last record leaves a page',()=>{
  assert.equal(lastCatalogPage(41,40),1);
  assert.equal(lastCatalogPage(40,40),0);
  assert.equal(lastCatalogPage(0,40),0);
  assert.equal(lastCatalogPage(10,0),0);
});
test('category guidance uses the actual configured codes and names',()=>{
  assert.equal(catalogCategoryHint({brakes:'Тормоза'}),'brakes — Тормоза');
  assert.equal(catalogCategoryHint({}),'не загружены');
});
