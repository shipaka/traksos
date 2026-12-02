import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import type { AuthUser } from '../src/http/router.ts';
import type { Db } from '../src/db/index.ts';
import { Hub } from '../src/realtime/hub.ts';
import { attachRealtimeGateway } from '../src/realtime/gateway.ts';

const ticket = 'x'.repeat(43);
const makeUser = (patch: Partial<AuthUser> = {}): AuthUser => ({
  id: 'synthetic-user', phone: '+79996662201', name: null,
  roles: ['client'], status: 'active', owner_id: null, ...patch,
});
type Options = {
  initial?: AuthUser;
  revalidate?: () => Promise<AuthUser | null>;
  preview?: () => Promise<{ admin_preview_until: Date | null } | null>;
  reauthEveryMs?: number;
};

async function fixture(options: Options = {}) {
  const initial = options.initial ?? makeUser();
  const hub = new Hub();
  const counts = { consume: 0, validate: 0, bearer: 0 };
  const server = http.createServer((_req, res) => res.end());
  const auth = {
    async consumeRealtimeTicket(value: string) {
      counts.consume++;
      return value === ticket ? { user: initial, sessionHash: 'synthetic-hash' } : null;
    },
    async authenticateRealtimeSession(_hash: string) {
      counts.validate++;
      return options.revalidate ? options.revalidate() : initial;
    },
    async authenticate(value: string | null | undefined) {
      counts.bearer++;
      if (value !== 'legacy-synthetic') return null;
      return counts.bearer === 1 ? initial : (options.revalidate ? options.revalidate() : initial);
    },
  };
  const db = { one: options.preview ?? (async () => ({ admin_preview_until: null })) } as unknown as Db;
  const wss = attachRealtimeGateway(server, { auth, hub }, db, {
    reauthEveryMs: options.reauthEveryMs ?? 60_000, pingEveryMs: 60_000,
  });
  const clients = new Set<WebSocket>();
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'ws://127.0.0.1:' + (server.address() as AddressInfo).port;
  function connect(query: string, headers?: Record<string, string>) {
    const ws = new WebSocket(base + '/ws?' + query, { headers, handshakeTimeout: 2000 });
    clients.add(ws);
    let sawHello = false;
    const outcome = new Promise<'hello' | 'closed'>((resolve, reject) => {
      ws.on('error', () => { /* rejected upgrades close without hello */ });
      ws.once('close', () => resolve('closed'));
      ws.once('message', raw => {
        try {
          const message = JSON.parse(String(raw));
          assert.deepEqual(message, { type: 'hello', userId: initial.id });
          sawHello = true;
          resolve('hello');
        } catch (error) { reject(error); }
      });
    });
    return { ws, outcome, sawHello: () => sawHello };
  }
  async function close() {
    for (const ws of clients) ws.terminate();
    for (const ws of wss.clients) ws.terminate();
    await new Promise<void>(resolve => wss.close(() => resolve()));
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
  return { connect, close, hub, counts, initial };
}

test('valid ticket gets a fresh session check before hello and hub registration', { timeout: 5000 }, async () => {
  const f = await fixture();
  try {
    assert.equal(await f.connect('ticket=' + ticket).outcome, 'hello');
    assert.equal(f.counts.consume, 1);
    assert.equal(f.counts.validate, 1);
    assert.equal(f.hub.online(f.initial.id), true);
  } finally { await f.close(); }
});

test('revoked or failed session between ticket consumption and upgrade never reaches hub', { timeout: 5000 }, async () => {
  for (const revalidate of [async () => null, async () => { throw new Error('DB unavailable'); }]) {
    const f = await fixture({ revalidate });
    try {
      assert.equal(await f.connect('ticket=' + ticket).outcome, 'closed');
      assert.equal(f.counts.validate, 1);
      assert.equal(f.hub.online(f.initial.id), false);
    } finally { await f.close(); }
  }
});

test('fresh user identity, role or owner scope mismatch rejects the upgrade', { timeout: 5000 }, async () => {
  for (const patch of [{ id: 'foreign-user' }, { roles: ['master'] }, { owner_id: 'changed-fleet' }, { status: 'blocked' }]) {
    const f = await fixture({ revalidate: async () => makeUser(patch) });
    try {
      assert.equal(await f.connect('ticket=' + ticket).outcome, 'closed');
      assert.equal(f.hub.online(f.initial.id), false);
    } finally { await f.close(); }
  }
});

test('expired preview is not registered, even if a stale mocked auth returns admin', { timeout: 5000 }, async () => {
  const f = await fixture({ initial: makeUser({ roles: ['admin'] }),
    preview: async () => ({ admin_preview_until: new Date(Date.now() - 1000) }) });
  try {
    assert.equal(await f.connect('ticket=' + ticket).outcome, 'closed');
    assert.equal(f.counts.validate, 1);
    assert.equal(f.hub.online(f.initial.id), false);
  } finally { await f.close(); }
});

test('duplicate or mixed ticket credentials never consume a ticket or fall back to bearer', { timeout: 5000 }, async () => {
  const f = await fixture();
  try {
    assert.equal(await f.connect('ticket=' + ticket + '&ticket=' + ticket).outcome, 'closed');
    assert.equal(await f.connect('ticket=' + ticket + '&token=legacy-synthetic').outcome, 'closed');
    assert.equal(await f.connect('ticket=' + ticket, { authorization: 'Bearer legacy-synthetic' }).outcome, 'closed');
    assert.equal(f.counts.consume, 0);
    assert.equal(f.counts.bearer, 0);
  } finally { await f.close(); }
});

test('legacy URL compatibility remains, but receives the same fresh authority check', { timeout: 5000 }, async () => {
  const valid = await fixture();
  try {
    assert.equal(await valid.connect('token=legacy-synthetic').outcome, 'hello');
    assert.equal(valid.counts.bearer, 2);
    assert.equal(valid.counts.consume, 0);
  } finally { await valid.close(); }
  const revoked = await fixture({ revalidate: async () => null });
  try {
    assert.equal(await revoked.connect('token=legacy-synthetic').outcome, 'closed');
    assert.equal(revoked.counts.bearer, 2);
    assert.equal(revoked.hub.online(revoked.initial.id), false);
  } finally { await revoked.close(); }
});

test('open socket closes on subsequent owner scope change without role change', { timeout: 5000 }, async () => {
  let current = makeUser();
  const f = await fixture({ revalidate: async () => current, reauthEveryMs: 20 });
  try {
    const { ws, outcome } = f.connect('ticket=' + ticket);
    assert.equal(await outcome, 'hello');
    const closed = new Promise<number>(resolve => ws.once('close', code => resolve(code)));
    current = makeUser({ owner_id: 'different-fleet' });
    assert.equal(await closed, 1008);
    assert.equal(f.hub.online(f.initial.id), false);
  } finally { await f.close(); }
});
