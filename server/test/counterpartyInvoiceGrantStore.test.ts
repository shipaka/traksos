import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import { config } from '../src/config.ts';
import type { CounterpartyInvoiceGrantRequest } from '../src/services/counterpartyInvoiceAccess.ts';
import { invoiceReviewSnapshotDigest, readPgCounterpartyInvoiceGrant, applyPgInvoiceGrant,
  invoiceGrantCommandDigest, type InvoiceGrantCommand, type InvoiceGrantApproval } from '../src/services/counterpartyInvoiceGrantStore.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const canonical={paymentId:id(2),orderId:id(3),payerId:id(4),buyerInn:'1234567890',
  invoiceNumber:'TS-1',historicalPayerId:null,buyerSnapshot:null,snapshotIdentity:null};
const target:CounterpartyInvoiceGrantRequest={actorId:id(1),sessionHash:'a'.repeat(64),paymentId:id(2),
  orderId:id(3),scopeId:id(4),counterpartyId:'tochka-invoice:'+id(2),snapshotDigest:invoiceReviewSnapshotDigest(canonical)};
const phone='+79990000001';
const originalPhones=[...config.adminPhones];
test.before(()=>{config.adminPhones.splice(0,config.adminPhones.length,phone);});
test.after(()=>{config.adminPhones.splice(0,config.adminPhones.length,...originalPhones);});
const command:InvoiceGrantCommand={target,expectedEpoch:'0',action:'issue',expiresAt:'2026-12-01T10:10:00.000Z',approvalId:id(5)};
const approve:InvoiceGrantApproval=async(_q,c)=>({approvalId:c.approvalId,commandDigest:invoiceGrantCommandDigest(c)});
type Guard=(sql:string,p:unknown[])=>Promise<unknown>;
const defaultGuard:Guard=async(sql)=>{
  if(sql.includes('from users'))return {phone,roles:['admin']};
  if(sql.includes('from sessions'))return {ok:1};
  if(sql.includes('from tochka_invoice_documents'))return {...canonical};
  throw Error('Unexpected guard query');
};
function fake(one:(sql:string,p:unknown[])=>Promise<unknown>,driver:Db['driver']='pg',guard:Guard=defaultGuard){
  const q={one:async(sql:string,p:unknown[])=>/from (users|sessions|tochka_invoice_documents)/.test(sql)?guard(sql,p):one(sql,p)} as Queryable;
  return {driver,tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
}
test('snapshot digest changes for any historical identity field',()=>{
  const row={paymentId:id(2),orderId:id(3),payerId:id(4),buyerInn:'1234567890',invoiceNumber:'TS-1',
    historicalPayerId:null,snapshotIdentity:null};
  const baseline=invoiceReviewSnapshotDigest(row);
  assert.match(baseline,/^[a-f0-9]{64}$/);
  assert.equal(invoiceReviewSnapshotDigest({...row}),baseline);
  for(const key of Object.keys(row))assert.notEqual(invoiceReviewSnapshotDigest({...row,[key]:'changed'}),baseline);
});
test('read exact grant under share lock and DB expiry; absent or mismatched row denied',async()=>{
  const q={one:async(sql:string,p:unknown[])=>{
    assert.match(sql,/traksos_finance_guard\.read_invoice_grant\(/);
    assert.deepEqual(p,[target.actorId,target.sessionHash,target.paymentId,target.orderId,target.scopeId,target.snapshotDigest]);
    return {...target,epoch:'2'};
  }} as Queryable;
  assert.equal((await readPgCounterpartyInvoiceGrant(q,target))?.epoch,'2');
  for(const row of [null,{...target,snapshotDigest:'c'.repeat(64),epoch:'2'},{...target,epoch:'0'}]){
    assert.equal(await readPgCounterpartyInvoiceGrant({one:async()=>row} as Queryable,target),null);
  }
  assert.equal(await readPgCounterpartyInvoiceGrant(q,{...target,counterpartyId:'other'}),null);
});
test('initial issue requires exact independent approval and no overwrite',async()=>{
  let reads=0;
  const db=fake(async(sql,p)=>{
    reads++;assert.match(sql,/traksos_finance_guard\.apply_invoice_grant\(/);
    assert.equal(p[8],'0');assert.equal(p[9],'1');assert.equal(p[10],true);return {epoch:'1'};
  });
  await assert.rejects(applyPgInvoiceGrant(db,command,async()=>null),/approval required/);
  await assert.rejects(applyPgInvoiceGrant(db,command,async()=>({approvalId:command.approvalId,commandDigest:'wrong'})),/approval required/);
  assert.equal(reads,0);
  assert.equal(await applyPgInvoiceGrant(db,command,approve),'1');
});
test('revocation and reissue use monotonic CAS and exact target',async()=>{
  const db=fake(async(sql,p)=>{
    assert.match(sql,/traksos_finance_guard\.apply_invoice_grant\(/);assert.equal(p[5],target.snapshotDigest);
    assert.equal(p[8],'2');assert.equal(p[9],'3');assert.equal(p[10],false);return {epoch:'3'};
  });
  assert.equal(await applyPgInvoiceGrant(db,{...command,expectedEpoch:'2',action:'revoke',expiresAt:null},approve),'3');
  await assert.rejects(applyPgInvoiceGrant(fake(async()=>null),{...command,expectedEpoch:'2'},approve),/reconcile/);
});
test('invalid commands and mini driver do not invoke approval or SQL',async()=>{
  let calls=0;
  const db=fake(async()=>{calls++;return null;});
  const a:InvoiceGrantApproval=async()=>{calls++;return null;};
  for(const patch of [{expectedEpoch:'01'},{expectedEpoch:'9223372036854775807'},{action:'revoke',expiresAt:null},
    {expiresAt:'2026-02-30T00:00:00.000Z'},{approvalId:'bad'},{target:{...target,scopeId:'bad'}}]){
    await assert.rejects(applyPgInvoiceGrant(db,{...command,...patch} as InvoiceGrantCommand,a),/Invalid/);
  }
  await assert.rejects(applyPgInvoiceGrant(fake(async()=>null,'mini'),command,a),/Invalid/);
  assert.equal(calls,0);
});
test('wrong acknowledgement and commit error do not report success',async()=>{
  await assert.rejects(applyPgInvoiceGrant(fake(async()=>({epoch:'2'})),command,approve),/reconcile/);
  const db=fake(async()=>({epoch:'1'}));
  db.tx=async()=>{throw Error('commit failed');};
  await assert.rejects(applyPgInvoiceGrant(db,command,approve),/commit failed/);
});

test('issuance locks exact canonical recipient and document before and after independent approval',async()=>{
  const sequence:string[]=[];
  const guard:Guard=async(sql,p)=>{
    assert.match(sql,/for share/);
    if(sql.includes('from users')){sequence.push('user');assert.deepEqual(p,[target.actorId]);}
    if(sql.includes('from sessions')){sequence.push('session');assert.deepEqual(p,[target.actorId,target.sessionHash]);}
    if(sql.includes('from tochka_invoice_documents')){sequence.push('document');assert.deepEqual(p,[target.paymentId]);}
    return defaultGuard(sql,p);
  };
  const db=fake(async()=>{sequence.push('write');return {epoch:'1'};},'pg',guard);
  assert.equal(await applyPgInvoiceGrant(db,command,async(q,c)=>{sequence.push('approval');return approve(q,c);}), '1');
  assert.deepEqual(sequence,['user','session','document','approval','user','session','document','write']);
});
test('stale or absent canonical document and expired recipient do not consume approval',async()=>{
  let approvals=0,writes=0;
  const a:InvoiceGrantApproval=async(q,c)=>{approvals++;return approve(q,c);};
  for(const stale of [null,{...canonical,orderId:id(8)},{...canonical,payerId:id(9)},{...canonical,buyerInn:'1234567891'}]){
    const db=fake(async()=>{writes++;return {epoch:'1'};},'pg',async(sql,p)=>
      sql.includes('from tochka_invoice_documents')?stale:defaultGuard(sql,p));
    await assert.rejects(applyPgInvoiceGrant(db,command,a),/target changed/);
  }
  const expired=fake(async()=>{writes++;return {epoch:'1'};},'pg',async(sql,p)=>
    sql.includes('from sessions')?null:defaultGuard(sql,p));
  await assert.rejects(applyPgInvoiceGrant(expired,command,a),/Нет доступа/);
  assert.equal(approvals,0);assert.equal(writes,0);
});
test('expiry after approval aborts issue but exact independently approved revoke remains possible',async()=>{
  let expired=false,writes=0;
  const guard:Guard=async(sql,p)=>expired&&sql.includes('from sessions')?null:defaultGuard(sql,p);
  const db=fake(async()=>{writes++;return {epoch:'2'};},'pg',guard);
  await assert.rejects(applyPgInvoiceGrant(db,command,async(q,c)=>{expired=true;return approve(q,c);}),/Нет доступа/);
  assert.equal(writes,0);
  assert.equal(await applyPgInvoiceGrant(db,{...command,expectedEpoch:'1',action:'revoke',expiresAt:null},approve),'2');
  assert.equal(writes,1);
});

test('canonical issue and revoke command digest match PostgreSQL AC golden vectors',()=>{
  const base={...command,target:{...target,snapshotDigest:'b'.repeat(64)}};
  assert.equal(invoiceGrantCommandDigest(base),'26567fb7d8397ae1c1cb730fdd88e8827fa0246e94f18ee2d35b92ed19a1d591');
  assert.equal(invoiceGrantCommandDigest({...base,expectedEpoch:'1',action:'revoke',expiresAt:null,approvalId:id(6)}),
    '0d85553e2be90024818ab314d1ec4f8011cae5b6f462731552da209d6c540274');
});

test('protected grant function errors never fall back to direct table writes',async()=>{
  let calls=0;
  const db=fake(async(sql)=>{
    calls++;assert.match(sql,/traksos_finance_guard\.apply_invoice_grant\(/);
    throw Error('permission denied for function');
  });
  await assert.rejects(applyPgInvoiceGrant(db,command,approve),/permission denied/);
  assert.equal(calls,1);
});
