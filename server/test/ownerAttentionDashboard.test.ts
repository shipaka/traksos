import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {decodeOwnerAttention,attentionEnabled} from '../../web/src/screens/adminOwnerAttentionView.ts';
import {projectOwnerAttention} from '../src/domain/ownerAttention.ts';
const path='/api/admin/owner-attention';
test('owner dashboard is disabled by default',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    assert.deepEqual(ok(await t.api('GET',path+'/capability',undefined,admin.token)),{enabled:false});
    assert.equal((await t.api('GET',path,undefined,admin.token)).status,403);
  }finally{await t.close();}
});
test('enabled dashboard preserves live admin ACL, invoice gate and query rejection',async()=>{
  const t=await setup({ownerAttention:{enabled:true,includeInvoiceDocuments:true,includePayoutReview:true}});
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),client=await t.login('+79991117771');
    assert.equal(attentionEnabled(ok(await t.api('GET',path+'/capability',undefined,admin.token))),true);
    assert.equal((await t.api('GET',path,undefined,client.token)).status,403);
    assert.equal((await t.api('GET',path+'?includeInvoiceDocuments=true',undefined,admin.token)).status,400);
    await t.db.query("insert into mod_cases(kind,title,text,priority) values('dispute','fixture','private fixture',1)");
    const result=decodeOwnerAttention(ok(await t.api('GET',path,undefined,admin.token)));
    assert.equal(result.sources.find(s=>s.source==='disputes')?.observed?.open,1);
    assert.equal(result.sources.find(s=>s.source==='invoice_document_review')?.observed,null);
    assert.equal(result.sources.find(s=>s.source==='payout_reconciliation')?.coverage,'partial');
    assert.equal(JSON.stringify(result).includes('private fixture'),false);
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[admin.id]);
    assert.equal((await t.api('GET',path,undefined,admin.token)).status,403);
  }finally{await t.close();}
});
test('dashboard decoder rejects malformed coverage, duplicate items and inconsistent counts',()=>{
  const result=projectOwnerAttention([{source:'disputes',coverage:'complete',records:[
    {id:'a',state:'open',priority:'high',appearedAt:10,updatedAt:20,dueAt:null}]}],100);
  assert.equal(decodeOwnerAttention(result).items.length,1);
  assert.throws(()=>decodeOwnerAttention({...result,complete:true}));
  assert.throws(()=>decodeOwnerAttention({...result,items:[...result.items,...result.items]}));
  assert.throws(()=>decodeOwnerAttention({...result,items:[]}));
  assert.throws(()=>decodeOwnerAttention({...result,sources:result.sources.slice(1)}));
});
