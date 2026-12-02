import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import { createPgCounterpartyRevisionFence, type CounterpartyEvidenceRevision } from '../src/services/counterpartyEvidenceRevision.ts';

const value: CounterpartyEvidenceRevision = { sourceId:'registry',scopeId:'scope-1',counterpartyId:'invoice-1',
  buyerInn:'0123456789',revision:7,generatedAt:'2026-12-01T10:00:00.000Z',digest:'a'.repeat(64) };
const signal = () => new AbortController().signal;
type Ack = { revision: string; digest: string };
function fake(handler: (sql: string, params: unknown[]) => Promise<Ack | null>, driver: Db['driver'] = 'pg') {
  const q = { async one(sql: string, params: unknown[]) { return handler(sql, params); } } as Queryable;
  return { driver, async tx<T>(fn: (q: Queryable) => Promise<T>) { return fn(q); } } as Db;
}
test('uses one atomic upsert and exact ack, no raw buyer INN in stored values', async () => {
  const fence = createPgCounterpartyRevisionFence(fake(async (sql,p) => {
    assert.match(sql,/on conflict \(stream_sha256\) do update/i);
    assert.match(sql,/f\.revision < excluded\.revision and f\.generated_at <= excluded\.generated_at/i);
    assert.match(sql,/f\.revision = excluded\.revision and f\.generated_at = excluded\.generated_at/i);
    assert.match(sql,/f\.payload_sha256 = excluded\.payload_sha256/i);
    assert.match(String(p[0]),/^[a-f0-9]{64}$/);
    assert.deepEqual(p.slice(1),['7',value.generatedAt,value.digest]);
    assert.ok(!p.includes(value.buyerInn));
    return {revision:'7',digest:value.digest};
  }));
  assert.equal(await fence(value,signal()),true);
});
test('stream identity is stable for retries and isolated by lookup and source', async () => {
  const keys: unknown[] = [];
  const fence = createPgCounterpartyRevisionFence(fake(async (_s,p) => {
    keys.push(p[0]); return {revision:String(p[1]),digest:String(p[3])};
  }));
  for (const patch of [{},{revision:8,digest:'b'.repeat(64)},{scopeId:'scope-2'},
    {counterpartyId:'invoice-2'},{buyerInn:'1123456789'},{sourceId:'other'}]) {
    assert.equal(await fence({...value,...patch},signal()),true);
  }
  assert.equal(keys[0],keys[1]);
  assert.equal(new Set(keys).size,5);
});
test('rejected SQL conditional update, wrong ack and failed transaction deny', async () => {
  for (const ack of [null,{revision:'6',digest:value.digest},{revision:'7',digest:'b'.repeat(64)}]) {
    assert.equal(await createPgCounterpartyRevisionFence(fake(async()=>ack))(value,signal()),false);
  }
  const db=fake(async()=>({revision:'7',digest:value.digest}));
  db.tx=async()=>{throw Error('commit failed');};
  assert.equal(await createPgCounterpartyRevisionFence(db)(value,signal()),false);
});
test('invalid input, aborted request and mini driver never reach SQL', async () => {
  let calls=0;
  const handler=async()=>{calls++;return {revision:'7',digest:value.digest};};
  const fence=createPgCounterpartyRevisionFence(fake(handler));
  for (const patch of [{revision:0},{revision:1.2},{revision:Number.MAX_SAFE_INTEGER+1},{digest:'x'},
    {generatedAt:'2026-02-30T00:00:00.000Z'},{buyerInn:'bad'},{scopeId:' scope'}]) {
    assert.equal(await fence({...value,...patch},signal()),false);
  }
  const ac=new AbortController();ac.abort();
  assert.equal(await fence(value,ac.signal),false);
  assert.equal(await createPgCounterpartyRevisionFence(fake(handler,'mini'))(value,signal()),false);
  assert.equal(calls,0);
});
test('abort during acknowledged transaction suppresses evidence', async()=>{
  const ac=new AbortController();
  const fence=createPgCounterpartyRevisionFence(fake(async()=>{
    ac.abort();return {revision:'7',digest:value.digest};
  }));
  assert.equal(await fence(value,ac.signal),false);
});
