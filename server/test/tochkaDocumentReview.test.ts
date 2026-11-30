import test from 'node:test';
import assert from 'node:assert/strict';
import {projectLocalInvoiceReview,readTochkaDocumentReview} from '../src/services/tochkaDocumentReview.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
const actor:AuthUser={id:'admin',phone:'',name:null,roles:['admin'],status:'active',owner_id:null};
const row={paymentId:'p1',orderId:'o1',createdAt:'2026-11-29T00:00:00Z',observedAt:'2026-11-30T00:00:00Z',status:'needs_review',sameOrderAmountCount:'2'};
test('local evidence never implies duplicate or settlement',()=>{
  const r=projectLocalInvoiceReview([row,{...row,paymentId:'p2',status:'sending'}],1);
  assert.deepEqual(r.items[0].reasons,['issuance_unknown','same_order_amount']);
  assert.equal(r.localListTruncated,true);assert.equal(r.coverage,'partial');
  assert.equal(r.confirmedDuplicate,false);assert.equal(r.settlementConfirmed,false);
  assert.equal(projectLocalInvoiceReview([{...row,status:'sending',sameOrderAmountCount:'1'}],1).items[0].reasons[0],'issuance_in_progress');
});
function fake(live:boolean){
  let reads=0;
  const q={one:async()=>live?{id:'admin'}:null,query:async(sql:string,params:unknown[])=>{
    reads++;assert.match(sql,/count\(\*\) over\(partition by order_id,total_kopecks\)/);
    assert.deepEqual(params,[2]);return [row];
  }} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  return {db,reads:()=>reads};
}
test('live admin check precedes data read, and invalid actor cannot read',async()=>{
  const denied=fake(false);
  await assert.rejects(readTochkaDocumentReview(denied.db,actor,1),{status:403});
  assert.equal(denied.reads(),0);
  const ok=fake(true);
  await assert.rejects(readTochkaDocumentReview(ok.db,{...actor,roles:['client']},1),{status:403});
  assert.equal(ok.reads(),0);
  const result=await readTochkaDocumentReview(ok.db,actor,1);
  assert.equal(ok.reads(),1);assert.equal(result.items.length,1);
});
