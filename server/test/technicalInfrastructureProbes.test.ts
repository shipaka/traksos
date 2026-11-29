import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tmpdir } from 'node:os';
import type { Queryable } from '../src/db/index.ts';
import { BoundedInfrastructureProbe, readFilesystemAvailableBytes, readPostgresRoundtripMs } from '../src/services/technicalInfrastructureProbes.ts';

test('filesystem reports safe integer available bytes on an existing local filesystem', async () => {
  const bytes = await readFilesystemAvailableBytes(tmpdir());
  assert.ok(Number.isSafeInteger(bytes) && bytes >= 0);
});
test('Postgres probe uses only SELECT 1 and monotonic roundtrip time', async () => {
  const calls: string[] = [];
  const db: Pick<Queryable, 'one'> = {
    async one<T>(sql: string): Promise<T | null> { calls.push(sql); return {ok: 1} as T; }
  };
  const times = [100, 112.5];
  assert.equal(await readPostgresRoundtripMs(db, () => times.shift()!), 12.5);
  assert.deepEqual(calls, ['select 1 as ok']);
  const badDb: Pick<Queryable, 'one'> = { async one<T>(): Promise<T | null> { return null; } };
  await assert.rejects(readPostgresRoundtripMs(badDb, () => 100), /unavailable/);
  const reversed = [100, 99];
  await assert.rejects(readPostgresRoundtripMs(db, () => reversed.shift()!), /unavailable/);
});
test('probe reports observed zero distinctly from failure and suppresses raw error data', async () => {
  const zero = new BoundedInfrastructureProbe('filesystem_available_bytes', 100, async () => 0, () => 1000);
  assert.deepEqual(await zero.sample(), {metric: 'filesystem_available_bytes', atMs: 1000, status: 'observed', value: 0});
  const failed = new BoundedInfrastructureProbe('postgres_roundtrip_ms', 100, async () => {
    throw new Error('private upstream credentials');
  }, () => 1000);
  assert.deepEqual(await failed.sample(), {metric: 'postgres_roundtrip_ms', atMs: 1000, status: 'unavailable', value: null});
  const invalid = new BoundedInfrastructureProbe('postgres_roundtrip_ms', 100, async () => Infinity);
  assert.equal((await invalid.sample()).status, 'unavailable');
});
test('deadline returns promptly but keeps one actual I/O slot occupied until settlement', async () => {
  let resolve!: (value: number) => void;
  let calls = 0;
  const pending = new Promise<number>(r => { resolve = r; });
  const probe = new BoundedInfrastructureProbe('postgres_roundtrip_ms', 10, async () => {
    calls++;
    return calls === 1 ? pending : 5;
  });
  const first = await probe.sample();
  assert.equal(first.status, 'timeout');
  assert.equal(first.value, null);
  assert.equal(probe.inFlight, true);
  assert.equal((await probe.sample()).status, 'busy');
  assert.equal(calls, 1);
  resolve(500);
  await new Promise<void>(r => setImmediate(r));
  assert.equal(probe.inFlight, false);
  const next = await probe.sample();
  assert.equal(next.status, 'observed');
  assert.equal(next.value, 5);
});
test('late rejection is consumed and releases slot without retrying automatically', async () => {
  let reject!: (error: Error) => void;
  const pending = new Promise<number>((_, r) => { reject = r; });
  let calls = 0;
  const probe = new BoundedInfrastructureProbe('filesystem_available_bytes', 10, () => {
    calls++;
    return pending;
  });
  assert.equal((await probe.sample()).status, 'timeout');
  reject(new Error('late failure'));
  await new Promise<void>(r => setImmediate(r));
  assert.equal(probe.inFlight, false);
  assert.equal(calls, 1);
});
test('invalid timeouts are rejected explicitly', () => {
  for (const limit of [0, -1, Infinity, 1.5, 2_147_483_648])
    assert.throws(() => new BoundedInfrastructureProbe('postgres_roundtrip_ms', limit, async () => 1), RangeError);
});

test('sealed probe drains actual late I/O and rejects new samples without additional work', async () => {
  let reject!: (e:Error)=>void;
  let calls=0,drained=false;
  const pending=new Promise<number>((_,r)=>{reject=r;});
  const probe=new BoundedInfrastructureProbe('postgres_roundtrip_ms',10,()=>{
    calls++;return pending;
  });
  assert.equal((await probe.sample()).status,'timeout');
  const stop=probe.sealAndDrain().then(()=>{drained=true;});
  await new Promise<void>(r=>setImmediate(r));
  assert.equal(drained,false);
  assert.equal(probe.inFlight,true);
  assert.equal((await probe.sample()).status,'unavailable');
  assert.equal(calls,1);
  reject(new Error('synthetic late failure'));
  await stop;
  assert.equal(drained,true);
  assert.equal(probe.inFlight,false);
  await probe.sealAndDrain();
  assert.equal((await probe.sample()).status,'unavailable');
  assert.equal(calls,1);
});
