import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {readOwnerOperationalSources} from '../src/services/ownerAttentionDisputes.ts';

test('invoice document source is opt-in, partial, deduplicated and never closes after an audit observation',{timeout:60000},async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),client=await t.login('+79991117771');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const outsider=(await t.db.one<AuthUser>('select * from users where id=$1',[client.id]))!;
    const order=(await t.db.one<{id:string}>(
      "insert into orders(client_id,created_by,service,zone_id,status) values ($1,$1,'electric','spb','searching') returning id",[client.id]))!;
    const separate=(await t.db.one<{id:string}>(
      "insert into orders(client_id,created_by,service,zone_id,status) values ($1,$1,'electric','spb','searching') returning id",[client.id]))!;
    async function invoice(orderId:string,amount:number,status:string,key:string){
      const p=(await t.db.one<{id:string}>(
        "insert into payments(order_id,kind,method,amount,client_fee,total,status,provider,idempotency_key) values ($1,'work','invoice',$2,0,$2,'pending','invoice',$3) returning id",[orderId,amount,key]))!;
      await t.db.query("insert into tochka_invoice_documents(payment_id,order_id,invoice_number,buyer_inn,total_kopecks,status) values($1,$2,$3,'7701234567',$4,$5)",[p.id,orderId,'TS-'+p.id,amount,status]);
      return p.id;
    }
    const a=await invoice(order.id,10000,'needs_review','a');
    const b=await invoice(order.id,10000,'issued','b');
    const c=await invoice(separate.id,10000,'sending','c');
    await invoice(separate.id,20000,'issued','d');
    const disabled=await readOwnerOperationalSources(t.db,actor);
    assert.equal(disabled.sources.find(s=>s.source==='invoice_document_review')?.observed,null);
    const enabled=()=>readOwnerOperationalSources(t.db,actor,{includeInvoiceDocuments:true});
    const result=await enabled();
    const signals=result.items.filter(x=>x.source==='invoice_document_review');
    assert.deepEqual(signals.map(x=>x.id).sort(),[a,b,c].sort());
    assert.ok(signals.every(x=>x.priority==='normal'&&x.dueAt===null&&x.state==='open'));
    assert.equal(result.sources.find(s=>s.source==='invoice_document_review')?.coverage,'partial');
    assert.equal(result.complete,false);
    assert.equal(JSON.stringify(result).includes('7701234567'),false);
    await t.db.query("insert into audit_log(actor_id,action,target,data) values($1,'tochka.invoice.review_observation.v1',$2,$3)",[admin.id,a,{decision:'reviewed_local'}]);
    assert.ok((await enabled()).items.some(x=>x.source==='invoice_document_review'&&x.id===a));
    await assert.rejects(readOwnerOperationalSources(t.db,outsider,{includeInvoiceDocuments:true}),{status:403});
    assert.equal((await t.db.one<{status:string}>('select status from payments where id=$1',[a]))?.status,'pending');
  }finally{await t.close();}
});

test('enabled empty local invoice source is partial rather than unavailable or proven complete',async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const out=await readOwnerOperationalSources(t.db,actor,{includeInvoiceDocuments:true});
    assert.deepEqual(out.sources.find(s=>s.source==='invoice_document_review'),
      {source:'invoice_document_review',coverage:'partial',observed:{open:0,deferred:0,overdue:0}});
  }finally{await t.close();}
});
