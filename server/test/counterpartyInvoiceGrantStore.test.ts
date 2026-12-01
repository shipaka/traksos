import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import type { CounterpartyInvoiceGrantRequest } from '../src/services/counterpartyInvoiceAccess.ts';
import { invoiceReviewSnapshotDigest, readPgCounterpartyInvoiceGrant, applyPgInvoiceGrant,
  invoiceGrantCommandDigest, type InvoiceGrantCommand, type InvoiceGrantApproval } from '../src/services/counterpartyInvoiceGrantStore.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const target:CounterpartyInvoiceGrantRequest={actorId:id(1),sessionHash:'a'.repeat(64),paymentId:id(2),
  orderId:id(3),scopeId:id(4),counterpartyId:'tochka-invoice:'+id(2),snapshotDigest:'b'.repeat(64)};
const command:InvoiceGrantCommand={target,expectedEpoch:'0',action:'issue',expiresAt:'2026-12-01T10:10:00.000Z',approvalId:id(5)};
const approve:InvoiceGrantApproval=async(_q,c)=>({approvalId:c.approvalId,commandDigest:invoiceGrantCommandDigest(c)});
function fake(one:(sql:string,p:unknown[])=>Promise<unknown>,driver:Db['driver']='pg'){
  const q={one} as unknown as Queryable;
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
    assert.match(sql,/active and expires_at>clock_timestamp\(\) for share/);
    assert.deepEqual(p,[target.actorId,target.sessionHash,target.paymentId,target.orderId,target.scopeId,target.snapshotDigest]);
    return {...target,epoch:'2'};
  }} as unknown as Queryable;
  assert.equal((await readPgCounterpartyInvoiceGrant(q,target))?.epoch,'2');
  for(const row of [null,{...target,snapshotDigest:'c'.repeat(64),epoch:'2'},{...target,epoch:'0'}]){
    assert.equal(await readPgCounterpartyInvoiceGrant({one:async()=>row} as unknown as Queryable,target),null);
  }
  assert.equal(await readPgCounterpartyInvoiceGrant(q,{...target,counterpartyId:'other'}),null);
});
test('initial issue requires exact independent approval and no overwrite',async()=>{
  let reads=0;
  const db=fake(async(sql,p)=>{
    reads++;assert.match(sql,/on conflict \(actor_id,session_hash,payment_id\) do nothing/);
    assert.match(sql,/interval '15 minutes'/);assert.equal(p[9],'1');return {epoch:'1'};
  });
  await assert.rejects(applyPgInvoiceGrant(db,command,async()=>null),/approval required/);
  await assert.rejects(applyPgInvoiceGrant(db,command,async()=>({approvalId:command.approvalId,commandDigest:'wrong'})),/approval required/);
  assert.equal(reads,0);
  assert.equal(await applyPgInvoiceGrant(db,command,approve),'1');
});
test('revocation and reissue use monotonic CAS and exact target',async()=>{
  const db=fake(async(sql,p)=>{
    assert.match(sql,/epoch=\$9::bigint/);assert.match(sql,/snapshot_sha256=\$6/);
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
