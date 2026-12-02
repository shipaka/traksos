import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';
import { Router, type AuthUser } from '../src/http/router.ts';
import { registerTochkaCounterpartyReviewRoutes } from '../src/http/tochkaCounterpartyReviewRoutes.ts';
import { readTochkaCounterpartyReview, type TochkaCounterpartyReviewDeps } from '../src/services/tochkaCounterpartyReview.ts';

const now = '2026-12-01T10:00:00.000Z';
const deps = (): TochkaCounterpartyReviewDeps => ({
  now: () => new Date(now), readTimeoutMs: 1000,
  readGrant: async (_q, request) => ({ ...request, epoch: '1' }), // synthetic grant only
  policy: { requiredFields: ['inn','kpp','legalName','bankDetails'],
    sources: [{ sourceId: 'registry', fields: ['inn','kpp','legalName'], maxAgeMs: 60000 }] },
  readEvidence: async ({ scopeId, counterpartyId, buyerInn }) => ({
    coverage: 'complete',
    observations: [{ scopeId, counterpartyId, sourceId: 'registry', evidenceId: 'synthetic-1',
      observedAt: now, values: { inn: buyerInn, kpp: '770101001', legalName: 'Synthetic company' } }],
  }),
});
async function fixture(t: Awaited<ReturnType<typeof setup>>) {
  const admin = await t.login('+79990000001');
  const customer = await t.login('+79996669991');
  const worker = await t.login('+79996669992','master');
  const actor = await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[admin.id]);
  assert.ok(actor);
  const order = await t.db.one<{id:string}>(
    "insert into orders(client_id,created_by,performer_id,service,zone_id,status) values ($1,$1,$2,'electric','spb','completed') returning id",
    [customer.id,worker.id]); assert.ok(order);
  const payment = await t.db.one<{id:string}>(
    "insert into payments(order_id,kind,method,amount,client_fee,total,status,provider,idempotency_key) values ($1,'work','invoice',1000000,50000,1050000,'pending','invoice',$2) returning id",
    [order.id,'counterparty-test-'+order.id]); assert.ok(payment);
  await t.db.query(
    "insert into tochka_invoice_documents(payment_id,order_id,invoice_number,buyer_inn,total_kopecks,status,created_by) values ($1,$2,$3,'7701234567',1050000,'sending',$4)",
    [payment.id,order.id,'TS-'+payment.id,admin.id]);
  return { actor, paymentId: payment.id, customerId: customer.id, token: admin.token };
}
test('local historical INN can match but missing historical fields prevent a complete review', { timeout: 60000 }, async () => {
  const t = await setup();
  try {
    const { actor, paymentId, customerId, token } = await fixture(t);
    const options = deps();
    const reader = options.readEvidence;
    options.readEvidence = async (input, signal) => {
      assert.equal(input.scopeId, customerId);
      assert.equal(input.counterpartyId, 'tochka-invoice:'+paymentId);
      assert.equal(input.buyerInn, '7701234567');
      return reader(input, signal);
    };
    const result = await readTochkaCounterpartyReview(t.db, actor, paymentId, options, token);
    assert.equal(result.status,'requires_review');
    assert.equal(result.snapshotCoverage,'partial');
    assert.equal(result.evidenceCoverage,'complete');
    assert.equal(result.fields[0].status,'matched');
    assert.ok(result.fields.slice(1).every(f=>f.status==='missing_document'));
    assert.equal(result.paymentAuthorized,false);
    assert.equal(JSON.stringify(result).includes('7701234567'),false);
    assert.equal(JSON.stringify(result).includes('Synthetic company'),false);
    assert.equal((await t.db.one<{status:string}>('select status from payments where id=$1',[paymentId]))?.status,'pending');
    const router = new Router();
    registerTochkaCounterpartyReviewRoutes(router,t.db);
    const route = '/api/admin/payments/'+paymentId+'/counterparty-review';
    assert.equal(router.match('GET',route),null);
    registerTochkaCounterpartyReviewRoutes(router,t.db,{enabled:true,evidence:options});
    assert.ok(router.match('GET',route));
  } finally { await t.close(); }
});
test('source failure, wrong scope, snapshot change and revoked admin never yield a complete review', { timeout: 60000 }, async () => {
  const t = await setup();
  try {
    const { actor, paymentId, token } = await fixture(t);
    const options = deps();
    let calls = 0;
    const failure = { ...options, readEvidence: async () => { calls++; throw new Error('secret source error'); } };
    await assert.rejects(readTochkaCounterpartyReview(t.db,{...actor,roles:['client']},paymentId,failure,token),/Нет доступа/);
    assert.equal(calls,0);
    const result = await readTochkaCounterpartyReview(t.db,actor,paymentId,failure,token);
    assert.equal(result.evidenceCoverage,'unavailable');
    assert.equal(result.fields[0].status,'missing_evidence');
    assert.equal(JSON.stringify(result).includes('secret source error'),false);
    const foreign = { ...options, readEvidence: async (input: Parameters<typeof options.readEvidence>[0], signal: AbortSignal) => {
      const data = await options.readEvidence(input,signal);
      return {...data, observations: data.observations.map(r=>({...r,scopeId:'foreign'}))};
    }};
    assert.equal((await readTochkaCounterpartyReview(t.db,actor,paymentId,foreign,token)).evidenceCoverage,'unavailable');
    const changing = { ...options, readEvidence: async (input: Parameters<typeof options.readEvidence>[0], signal: AbortSignal) => {
      await t.db.query("update tochka_invoice_documents set buyer_inn='7701234568' where payment_id=$1",[paymentId]);
      return options.readEvidence(input,signal);
    }};
    await assert.rejects(readTochkaCounterpartyReview(t.db,actor,paymentId,changing,token),/Документ изменился/);
    const revoked = { ...options, readEvidence: async (input: Parameters<typeof options.readEvidence>[0], signal: AbortSignal) => {
      await t.db.query("update users set roles=array['client']::text[] where id=$1",[actor.id]);
      return options.readEvidence(input,signal);
    }};
    await assert.rejects(readTochkaCounterpartyReview(t.db,actor,paymentId,revoked,token),/Нет доступа/);
  } finally { await t.close(); }
});

test('session revocation and changed document grant during evidence collection deny response', { timeout: 60000 }, async () => {
  const t = await setup();
  try {
    const { actor, paymentId, token } = await fixture(t);
    const options = deps();
    let reads = 0;
    const guarded = { ...options, readEvidence: async (input: Parameters<typeof options.readEvidence>[0], signal: AbortSignal) => {
      reads++; return options.readEvidence(input, signal);
    }};
    await assert.rejects(readTochkaCounterpartyReview(t.db, actor, paymentId, guarded, ''), /Нет доступа/);
    await assert.rejects(readTochkaCounterpartyReview(t.db, actor, paymentId, {...guarded, readGrant:async()=>null}, token), /Нет доступа/);
    assert.equal(reads, 0);
    let epoch = '1';
    const changed = {...guarded, readGrant:async (_q: import('../src/db/index.ts').Queryable,
      request: Parameters<TochkaCounterpartyReviewDeps['readGrant']>[1]) => ({...request, epoch}),
      readEvidence: async (input: Parameters<typeof options.readEvidence>[0], signal: AbortSignal) => {
        epoch='2'; return guarded.readEvidence(input,signal);
      }};
    await assert.rejects(readTochkaCounterpartyReview(t.db,actor,paymentId,changed,token), /Нет доступа/);
    const revoked = {...guarded, readEvidence:async (input: Parameters<typeof options.readEvidence>[0], signal:AbortSignal) => {
      await t.db.query('delete from sessions where user_id=$1',[actor.id]);
      return guarded.readEvidence(input,signal);
    }};
    await assert.rejects(readTochkaCounterpartyReview(t.db,actor,paymentId,revoked,token), /Нет доступа/);
  } finally { await t.close(); }
});

test('provider boundary rejects malformed values, extra fields and duplicate observations', { timeout: 60000 }, async () => {
  const t = await setup();
  try {
    const { actor, paymentId, token } = await fixture(t);
    const options = deps();
    const variants: Array<(r: Awaited<ReturnType<typeof options.readEvidence>>) => unknown> = [
      r => ({...r, observations: r.observations.map(o => ({...o, values: {...o.values, inn:'invalid'}}))}),
      r => ({...r, observations: r.observations.map(o => ({...o, values: {...o.values,
        bankDetails:{bik:'044525225',account:'12345678901234567890'}}}))}),
      r => ({...r, observations: [...r.observations,...r.observations]}),
      r => ({...r, privatePayload:'unexpected'}),
      r => ({...r, observations: r.observations.map(o => ({...o, observedAt:'invalid'}))}),
    ];
    for (const variant of variants) {
      const badSource: TochkaCounterpartyReviewDeps = {...options, readEvidence: async (input,signal) =>
        variant(await options.readEvidence(input,signal)) as Awaited<ReturnType<typeof options.readEvidence>>};
      const review = await readTochkaCounterpartyReview(t.db,actor,paymentId,badSource,token);
      assert.equal(review.evidenceCoverage,'unavailable');
      assert.equal(review.fields[0].status,'missing_evidence');
      assert.equal(review.paymentAuthorized,false);
    }
  } finally { await t.close(); }
});

test('second ACL read cannot mutate the already copied evidence', { timeout: 60000 }, async () => {
  const t = await setup();
  try {
    const { actor, paymentId, token } = await fixture(t);
    const options = deps();
    let retained: Awaited<ReturnType<typeof options.readEvidence>> | undefined;
    let grants = 0;
    const guarded: TochkaCounterpartyReviewDeps = {...options,
      readEvidence: async (input,signal) => {
        retained = await options.readEvidence(input,signal);
        return retained;
      },
      readGrant: async (_q,request) => {
        if (++grants === 2 && retained) retained.observations[0]!.values.inn = '7701234568';
        return {...request,epoch:'1'};
      },
    };
    const review = await readTochkaCounterpartyReview(t.db,actor,paymentId,guarded,token);
    assert.equal(grants,2);
    assert.equal(retained?.observations[0]?.values.inn,'7701234568');
    assert.equal(review.fields[0].status,'matched');
    assert.equal(review.evidenceCoverage,'complete');
    assert.equal(review.automaticCorrection,false);
  } finally { await t.close(); }
});
