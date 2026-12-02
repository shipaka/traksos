import { test } from "node:test";
import assert from "node:assert/strict";
import type { Db } from "../src/db/index.ts";
import { readLinkedFeeEvidence, type LinkedFeeRequest, type LinkedFeeApproval,
  type LinkedFeeRecognition, type LinkedFeeCandidate } from "../src/services/ltvLinkedFeeEvidence.ts";

const paymentId = "00000000-0000-0000-0000-000000000001";
const orderId = "00000000-0000-0000-0000-000000000002";
const customerId = "00000000-0000-0000-0000-000000000003";
const performerId = "00000000-0000-0000-0000-000000000004";
const scope: LinkedFeeRequest = { paymentId, customerId, observedThrough: "2026-11-30", recognitionRevision: "review-1" };
const payment = { paymentId, orderId, customerId, performerId, method: "invoice", provider: "invoice",
  status: "captured", total: "1050000", refunded: "0", paymentCount: "1", todayMsk: "2026-12-01" };
const rows = [
  { orderId, paymentId, account: "client", kind: "payment", amount: "-1050000", performerId: null },
  { orderId, paymentId, account: "performer", kind: "earning", amount: "950000", performerId },
  { orderId, paymentId, account: "platform", kind: "fee", amount: "100000", performerId: null },
];
function db(p: unknown = payment, postings: unknown[] = rows, driver = "pg") {
  const calls: {sql: string; args?: unknown[]}[] = [];
  const q = {
    async query(sql: string, args?: unknown[]) {
      calls.push({sql,args});
      return sql.startsWith("set transaction") ? [] : postings;
    },
    async one(sql: string, args?: unknown[]) {
      calls.push({sql,args}); return p;
    },
  };
  return { calls, database: {driver, tx: async (fn: (value: typeof q) => unknown) => fn(q)} as unknown as Db };
}
function approve(patch: Partial<LinkedFeeApproval> = {}): LinkedFeeRecognition {
  return { async approved(_q, candidate) { return { ...candidate,
    outcome: "reconciled_real_bank_fee", recognizedOn: "2026-11-15", statementEvidenceId: "bank-record-1", ...patch }; } };
}
const noApproval: LinkedFeeRecognition = { async approved() { return null; } };
test("exact independently recognized invoice emits only own fee, not gross payment", async () => {
  const x = db();
  assert.deepEqual(await readLinkedFeeEvidence(x.database,scope,approve()), {
    status:"recognized", entry:{id:"invoice-fee:"+paymentId,customerId,currency:"RUB",
      recognizedOn:"2026-11-15",kind:"platform_fee",minor:"100000"},
  });
  assert.match(x.calls[0].sql,/repeatable read read only/);
  assert.deepEqual(x.calls[1].args,[paymentId,customerId]);
  assert.deepEqual(x.calls[2].args,[orderId,paymentId]);
  assert.match(x.calls[2].sql,/order_id=\$1 or payment_id=\$2 limit 4/);
});
test("captured and balanced without independent bank evidence is unavailable",async()=>{
  assert.deepEqual(await readLinkedFeeEvidence(db().database,scope,noApproval), {status:"unavailable",reason:"unconfirmed"});
});
test("mock, non-invoice, refunded, multiple-payment or pending records are never recognized",async()=>{
  for(const patch of [{provider:"mock"},{method:"online"},{refunded:"1"},{paymentCount:"2"},{status:"pending"}]){
    assert.deepEqual(await readLinkedFeeEvidence(db({...payment,...patch}).database,scope,approve()),
      {status:"unavailable",reason:"unsupported"});
  }
});
test("unclosed MSK day, wrong customer, and mini driver fail closed",async()=>{
  assert.deepEqual(await readLinkedFeeEvidence(db().database,{...scope,observedThrough:"2026-12-01"},approve()),
    {status:"unavailable",reason:"unclosed_day"});
  assert.deepEqual(await readLinkedFeeEvidence(db({...payment,customerId:performerId}).database,scope,approve()),
    {status:"unavailable",reason:"missing"});
  const mini=db(payment,rows,"mini");
  assert.deepEqual(await readLinkedFeeEvidence(mini.database,scope,approve()),{status:"unavailable",reason:"unsupported"});
  assert.equal(mini.calls.length,0);
});
test("extra, unlinked, misassigned and unbalanced ledger rows are rejected",async()=>{
  for(const postings of [[...rows,rows[2]], [rows[0],rows[1],{...rows[2],paymentId:null}],
    [rows[0],{...rows[1],performerId:customerId},rows[2]], [rows[0],rows[1],{...rows[2],amount:"99999"}]]){
    assert.deepEqual(await readLinkedFeeEvidence(db(payment,postings).database,scope,approve()),
      {status:"unavailable",reason:"unallocated_or_ambiguous"});
  }
});
test("approval is bound to the exact group, customer, revision, gross and closed date",async()=>{
  for(const patch of [{groupDigest:"0".repeat(64)},{customerId:performerId},{recognitionRevision:"old"},
    {grossMinor:"1"},{feeMinor:"1"},{observedThrough:"2026-11-29"},{recognizedOn:"2026-12-01"},
    {statementEvidenceId:""}]){
    assert.deepEqual(await readLinkedFeeEvidence(db().database,scope,approve(patch)),
      {status:"unavailable",reason:"unconfirmed"});
  }
});
test("digest is stable for row ordering but changes with redistribution of fees",async()=>{
  const digests:string[]=[];
  const recognition: LinkedFeeRecognition={async approved(_q,candidate:Readonly<LinkedFeeCandidate>){
    digests.push(candidate.groupDigest);return null;
  }};
  await readLinkedFeeEvidence(db().database,scope,recognition);
  await readLinkedFeeEvidence(db(payment,[...rows].reverse()).database,scope,recognition);
  await readLinkedFeeEvidence(db(payment,[rows[0],{...rows[1],amount:"949999"},{...rows[2],amount:"100001"}]).database,scope,recognition);
  assert.equal(digests[0],digests[1]);assert.notEqual(digests[0],digests[2]);
});
test("provider read failures propagate without fabricated recognition",async()=>{
  await assert.rejects(readLinkedFeeEvidence(db().database,scope,{async approved(){throw new Error("source unavailable");}}),
    /source unavailable/);
});
