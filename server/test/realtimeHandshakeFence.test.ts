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
  handshakeDeadlineMs?: number;
  reauthDeadlineMs?: number;
  handshakeCapacity?: number;
  reauthCapacity?: number;
  reauthSpreadMs?: number;
  reauthBusyWaitMs?: number;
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
    handshakeDeadlineMs: options.handshakeDeadlineMs,
    reauthDeadlineMs: options.reauthDeadlineMs,
    handshakeCapacity: options.handshakeCapacity,
    reauthCapacity: options.reauthCapacity,
    reauthSpreadMs: options.reauthSpreadMs ?? 0,
    reauthBusyWaitMs: options.reauthBusyWaitMs ?? 0,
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const turn = () => new Promise<void>(resolve => setImmediate(resolve));

test('stalled final handshake auth closes transport, late success cannot register it', { timeout: 5000 }, async () => {
  const started = deferred<void>();
  const pending = deferred<AuthUser | null>();
  const f = await fixture({ handshakeDeadlineMs: 150,
    revalidate: () => { started.resolve(); return pending.promise; } });
  try {
    const { outcome, sawHello } = f.connect('ticket=' + ticket);
    await started.promise;
    assert.equal(await outcome, 'closed');
    assert.equal(f.hub.online(f.initial.id), false);
    pending.resolve(f.initial);
    await turn();
    assert.equal(sawHello(), false);
    assert.equal(f.hub.online(f.initial.id), false);
    assert.equal(f.counts.validate, 1);
  } finally { pending.resolve(null); await f.close(); }
});

test('stalled preview lookup ends the handshake without a later session query', { timeout: 5000 }, async () => {
  const started = deferred<void>();
  const preview = deferred<{ admin_preview_until: Date | null } | null>();
  const f = await fixture({ initial: makeUser({ roles: ['admin'] }), handshakeDeadlineMs: 150,
    preview: () => { started.resolve(); return preview.promise; } });
  try {
    const { outcome } = f.connect('ticket=' + ticket);
    await started.promise;
    assert.equal(await outcome, 'closed');
    preview.resolve({ admin_preview_until: null });
    await turn();
    assert.equal(f.counts.validate, 0);
    assert.equal(f.hub.online(f.initial.id), false);
  } finally { preview.resolve(null); await f.close(); }
});

test('periodic auth deadline removes live routing and ignores a late successful result', { timeout: 5000 }, async () => {
  const pending = deferred<AuthUser | null>();
  const started = deferred<void>();
  let checks = 0;
  const f = await fixture({ reauthEveryMs: 20, reauthDeadlineMs: 150,
    revalidate: () => {
      if (++checks === 1) return Promise.resolve(makeUser());
      started.resolve();
      return pending.promise;
    } });
  try {
    const { ws, outcome } = f.connect('ticket=' + ticket);
    assert.equal(await outcome, 'hello');
    const closed = new Promise<number>(resolve => ws.once('close', code => resolve(code)));
    await started.promise;
    assert.equal(await closed, 1008);
    assert.equal(f.hub.online(f.initial.id), false);
    assert.equal(checks, 2, 'no overlapping or replacement auth while stalled');
    pending.resolve(makeUser());
    await turn();
    assert.equal(f.hub.online(f.initial.id), false);
    assert.equal(checks, 2);
  } finally { pending.resolve(null); await f.close(); }
});

test('healthy periodic auth continues without removing an active connection', { timeout: 5000 }, async () => {
  const checked = deferred<void>();
  let checks = 0;
  const f = await fixture({ reauthEveryMs: 20, reauthDeadlineMs: 150,
    revalidate: async () => {
      if (++checks === 3) checked.resolve();
      return makeUser();
    } });
  try {
    const { outcome } = f.connect('ticket=' + ticket);
    assert.equal(await outcome, 'hello');
    await checked.promise;
    await turn();
    assert.equal(f.hub.online(f.initial.id), true);
    assert.ok(checks >= 3);
  } finally { await f.close(); }
});

test('handshake admission rejects excess work before ticket use and retains timed-out leases', { timeout: 5000 }, async () => {
  const pending = deferred<AuthUser | null>();
  const started = deferred<void>();
  let checks = 0;
  const f = await fixture({ handshakeCapacity: 1, handshakeDeadlineMs: 200,
    revalidate: () => {
      if (++checks === 1) { started.resolve(); return pending.promise; }
      return Promise.resolve(makeUser());
    } });
  try {
    const first = f.connect('ticket=' + ticket);
    await started.promise;
    assert.equal(await f.connect('ticket=' + ticket).outcome, 'closed');
    assert.equal(f.counts.consume, 1, 'overload cannot consume another ticket');
    assert.equal(await first.outcome, 'closed');
    assert.equal(await f.connect('ticket=' + ticket).outcome, 'closed');
    assert.equal(f.counts.consume, 1, 'timeout is not completion of auth work');
    pending.resolve(makeUser());
    await turn();
    assert.equal(await f.connect('ticket=' + ticket).outcome, 'hello');
    assert.equal(f.counts.consume, 2);
    assert.equal(first.sawHello(), false);
  } finally { pending.resolve(null); await f.close(); }
});

test('stalled periodic work cannot consume the separate handshake admission lane', { timeout: 5000 }, async () => {
  const pending = deferred<AuthUser | null>();
  const started = deferred<void>();
  let checks = 0;
  const f = await fixture({ handshakeCapacity: 1, reauthCapacity: 1,
    reauthEveryMs: 100, reauthDeadlineMs: 1500,
    revalidate: () => {
      if (++checks === 2) { started.resolve(); return pending.promise; }
      return Promise.resolve(makeUser());
    } });
  try {
    const first = f.connect('ticket=' + ticket);
    assert.equal(await first.outcome, 'hello');
    await started.promise;
    const second = f.connect('ticket=' + ticket);
    assert.equal(await second.outcome, 'hello');
    const closed = new Promise<number>(resolve => second.ws.once('close', resolve));
    assert.equal(await closed, 1013, 'busy periodic admission must fail closed');
    assert.equal(checks, 3, 'excess periodic check must not start');
    assert.equal(f.hub.online(f.initial.id), true);
    pending.resolve(makeUser());
    await turn();
    assert.equal(first.ws.readyState, WebSocket.OPEN);
  } finally { pending.resolve(null); await f.close(); }
});

test('short periodic saturation can recover before the fixed busy window closes', { timeout: 5000 }, async () => {
  const pending = deferred<AuthUser | null>();
  const firstStarted = deferred<void>();
  const secondChecked = deferred<void>();
  let checks = 0;
  const f = await fixture({ reauthCapacity: 1, reauthEveryMs: 150,
    reauthDeadlineMs: 1000, reauthBusyWaitMs: 250,
    revalidate: () => {
      if (++checks === 2) { firstStarted.resolve(); return pending.promise; }
      if (checks === 4) secondChecked.resolve();
      return Promise.resolve(makeUser());
    } });
  try {
    const first = f.connect('ticket=' + ticket);
    assert.equal(await first.outcome, 'hello');
    await firstStarted.promise;
    const second = f.connect('ticket=' + ticket);
    assert.equal(await second.outcome, 'hello');
    const firstClosed = new Promise<void>(resolve => first.ws.once('close', () => resolve()));
    first.ws.close();
    await firstClosed;
    await new Promise<void>(resolve => setTimeout(resolve, 190));
    assert.equal(second.ws.readyState, WebSocket.OPEN);
    assert.equal(checks, 3, 'no periodic query starts before the occupied lease settles');
    pending.resolve(makeUser());
    await secondChecked.promise;
    await turn();
    assert.equal(second.ws.readyState, WebSocket.OPEN);
    assert.equal(f.hub.online(f.initial.id), true);
  } finally { pending.resolve(null); await f.close(); }
});

test('persistent saturation closes the waiting socket without starting another check', { timeout: 5000 }, async () => {
  const pending = deferred<AuthUser | null>();
  const started = deferred<void>();
  let checks = 0;
  const f = await fixture({ reauthCapacity: 1, reauthEveryMs: 120,
    reauthDeadlineMs: 1000, reauthBusyWaitMs: 80,
    revalidate: () => {
      if (++checks === 2) { started.resolve(); return pending.promise; }
      return Promise.resolve(makeUser());
    } });
  try {
    const first = f.connect('ticket=' + ticket);
    assert.equal(await first.outcome, 'hello');
    await started.promise;
    const second = f.connect('ticket=' + ticket);
    assert.equal(await second.outcome, 'hello');
    const closed = new Promise<number>(resolve => second.ws.once('close', resolve));
    assert.equal(await closed, 1013);
    assert.equal(checks, 3);
    assert.equal(first.ws.readyState, WebSocket.OPEN);
  } finally { pending.resolve(null); await f.close(); }
});

test('invalid chat capability is rejected before ticket consumption', {timeout:5000}, async()=>{
  const f=await fixture();
  try{
    assert.equal(await f.connect('ticket='+ticket+'&hints=1&hints=0').outcome,'closed');
    assert.equal(await f.connect('ticket='+ticket+'&hints=unknown').outcome,'closed');
    assert.equal(f.counts.consume,0);
  }finally{await f.close();}
});

test('opted-in real socket receives chat hint while legacy socket retains full event', {timeout:5000}, async()=>{
  const f=await fixture();
  try{
    const old=f.connect('ticket='+ticket);
    assert.equal(await old.outcome,'hello');
    const modern=f.connect('ticket='+ticket+'&hints=1');
    assert.equal(await modern.outcome,'hello');
    const oldEvent=new Promise<unknown>(resolve=>old.ws.once('message',raw=>resolve(JSON.parse(String(raw)))));
    const newEvent=new Promise<unknown>(resolve=>modern.ws.once('message',raw=>resolve(JSON.parse(String(raw)))));
    const orderId='d39d2600-f992-4d2d-99d8-04df29affc0a';
    const event={type:'chat',message:{order_id:orderId,body:'private text'}};
    f.hub.send([f.initial.id],event);
    assert.deepEqual(await oldEvent,event);
    assert.deepEqual(await newEvent,{type:'chat_hint',orderId});
  }finally{await f.close();}
});
