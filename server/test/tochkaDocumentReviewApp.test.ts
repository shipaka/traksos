import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {decodeInvoiceReviewList,documentReviewEnabled} from '../../web/src/screens/adminDocumentReviewView.ts';
const path='/api/admin/tochka-document-review';
test('document review is default off; no invoice list exposed',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001','admin');
    const cap=await t.api('GET',path+'/capability',undefined,admin.token);
    assert.equal(cap.status,200);assert.deepEqual(cap.body,{enabled:false});
    assert.equal((await t.api('GET',path,undefined,admin.token)).status,403);
  }finally{await t.close();}
});
test('enabled read-only document review rejects invalid query and foreign role',async()=>{
  const t=await setup({tochkaDocumentReviewEnabled:true});
  try{
    const admin=await t.login('+79990000001','admin'),client=await t.login('+79990000009','client');
    assert.equal((await t.api('GET',path,undefined,client.token)).status,403);
    assert.equal((await t.api('GET',path+'/capability',undefined,client.token)).status,403);
    if(t.db.driver!=='pg'){
      assert.deepEqual((await t.api('GET',path+'/capability',undefined,admin.token)).body,{enabled:false});
      return;
    }
    const cap=await t.api('GET',path+'/capability',undefined,admin.token);
    assert.equal(cap.status,200);assert.equal(documentReviewEnabled(cap.body),true);
    for(const query of ['?limit=0','?limit=201','?limit=1&limit=2','?other=1'])
      assert.equal((await t.api('GET',path+query,undefined,admin.token)).status,400);
    const list=await t.api('GET',path+'?limit=1',undefined,admin.token);
    assert.equal(list.status,200);assert.deepEqual(decodeInvoiceReviewList(list.body),{localListTruncated:false,items:[]});
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[admin.id]);
    assert.equal((await t.api('GET',path,undefined,admin.token)).status,403);
  }finally{await t.close();}
});
test('UI refuses overclaimed coverage, unknown reasons and malformed identifiers',()=>{
  const valid={source:'tochka_local_invoice_journal',coverage:'partial',confirmedDuplicate:false,
    settlementConfirmed:false,automaticResolution:false,localListTruncated:false,items:[
      {paymentId:'11111111-1111-4111-8111-111111111111',orderId:'22222222-2222-4222-8222-222222222222',
        createdAt:'2026-11-30T00:00:00Z',reasons:['same_order_amount']}]};
  assert.equal(decodeInvoiceReviewList(valid).items.length,1);
  assert.throws(()=>decodeInvoiceReviewList({...valid,coverage:'complete'}));
  assert.throws(()=>decodeInvoiceReviewList({...valid,settlementConfirmed:true}));
  assert.throws(()=>decodeInvoiceReviewList({...valid,items:[{...valid.items[0],reasons:['unknown']}]}));
  assert.throws(()=>decodeInvoiceReviewList({...valid,items:[{...valid.items[0],paymentId:'x'}]}));
  assert.throws(()=>decodeInvoiceReviewList({...valid,items:[valid.items[0],valid.items[0]]}));
  assert.equal(documentReviewEnabled({enabled:'true'}),false);
});
