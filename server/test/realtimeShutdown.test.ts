import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { attachRealtimeGateway, type RealtimeGatewayDependencies } from '../src/realtime/gateway.ts';
import { ShutdownWork } from '../src/http/shutdownWork.ts';
import { Hub } from '../src/realtime/hub.ts';
import type { Db } from '../src/db/index.ts';

function barrier() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}

test('shutdown denies a pending WebSocket upgrade after authentication completes', { timeout: 5000 }, async () => {
  const work = new ShutdownWork();
  const entered = barrier(), authGate = barrier();
  const hub = new Hub();
  // Minimal trusted server-side auth fixture; no database or real credentials.
  const app = {
    hub,
    auth: {
      async authenticate() {
        entered.release();
        await authGate.wait;
        return { id: 'fixture-user', roles: ['client'] };
      },
    },
  } as unknown as RealtimeGatewayDependencies;
  const db = {} as Db;
  const server = http.createServer();
  const wss = attachRealtimeGateway(server, app, db, { work });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  const client = new WebSocket('ws://127.0.0.1:' + address.port + '/ws', {
    headers: { authorization: 'Bearer fixture' },
  });
  let opened = false;
  client.on('open', () => { opened = true; });
  client.on('error', () => { /* refusal during shutdown is expected */ });
  const closed = new Promise<void>(resolve => client.once('close', () => resolve()));
  try {
    await entered.wait;
    assert.equal(work.pending, 1);
    const draining = work.drain(1000);
    authGate.release();
    await closed;
    assert.deepEqual(await draining, { drained: true, pending: 0 });
    assert.equal(opened, false);
    assert.equal(wss.clients.size, 0);
    assert.equal(hub.online('fixture-user'), false);
  } finally {
    authGate.release();
    client.terminate();
    await closed;
    await new Promise<void>(resolve => wss.close(() => resolve()));
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('in-flight WebSocket reauthentication is tracked even when socket closes', { timeout: 5000 }, async () => {
  const work = new ShutdownWork();
  const entered = barrier(), authGate = barrier();
  const hub = new Hub();
  let calls = 0;
  const user = { id: 'fixture-user', roles: ['client'] };
  const app = {
    hub,
    auth: {
      async authenticate() {
        if (++calls > 1) {
          entered.release();
          await authGate.wait;
        }
        return user;
      },
    },
  } as unknown as RealtimeGatewayDependencies;
  const server = http.createServer();
  const wss = attachRealtimeGateway(server, app, {} as Db, { work, reauthEveryMs: 10 });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const client = new WebSocket('ws://127.0.0.1:' + (server.address() as AddressInfo).port + '/ws', {
    headers: { authorization: 'Bearer fixture' },
  });
  client.on('error', () => {});
  const closed = new Promise<void>(resolve => client.once('close', () => resolve()));
  try {
    await once(client, 'open');
    await entered.wait;
    work.stopAdmission();
    for (const ws of wss.clients) ws.close(1012, 'Service restart');
    await closed;
    assert.deepEqual(await work.drain(0), { drained: false, pending: 1 });
    authGate.release();
    assert.deepEqual(await work.drain(1000), { drained: true, pending: 0 });
  } finally {
    authGate.release();
    client.terminate();
    await closed;
    await new Promise<void>(resolve => wss.close(() => resolve()));
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
