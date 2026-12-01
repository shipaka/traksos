import test from 'node:test';
import assert from 'node:assert/strict';
import { displayImport,displayDecision,registerMiniDisplayResearch } from '../src/services/miniDisplayResearch.ts';
import { Router } from '../src/http/router.ts';
import type { Db } from '../src/db/index.ts';
const group={edition:'VIE_101',target:'vie-tebs',code:'999/99',status:'NOT_FOUND'};
const row={schema:1,kind:'DISPLAY_REFERENCE_GAPS',items:[{group,count:1}]};
test('display snapshots stay separate and edition scoped',()=>{
  assert.equal(displayImport.safeParse(row).success,true);
  for(const patch of [{target:'zf-tebs-e'},{code:'12345678901234567'},{status:'EXACT_REFERENCE'},{raw:'001122'}])
    assert.equal(displayImport.safeParse({...row,items:[{group:{...group,...patch},count:1}]}).success,false);
  assert.equal(displayImport.safeParse({...row,items:[...row.items,...row.items]}).success,false);
  assert.equal(displayDecision.safeParse({group,revision:0,status:'DOCUMENTED',evidence:''}).success,false);
  assert.equal(displayDecision.safeParse({group,revision:0,status:'DOCUMENTED',evidence:'Reference reviewed'}).success,true);
});
test('display research is administrator only',()=>{
  const r=new Router();registerMiniDisplayResearch(r,{} as Db,()=>false);
  for(const [method,path] of [['POST','import'],['GET','groups'],['POST','review']])
    assert.deepEqual(r.match(method,'/api/admin/mini-display-research/'+path)?.route.auth,['admin']);
});
