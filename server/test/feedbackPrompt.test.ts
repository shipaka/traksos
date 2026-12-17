import test from 'node:test';
import assert from 'node:assert/strict';
import { feedbackVisit, feedbackSent, claimFeedbackPrompt } from '../src/services/feedbackPrompt.ts';
import type { Db, Queryable } from '../src/db/index.ts';

const day = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 86400000);
test('three distinct days, no orders needed, no same-day refresh or early prompt', () => {
  const first = feedbackVisit(null, day(0), () => 0);
  assert.equal(first.show, false);
  assert.deepEqual(first.state.next_prompt, day(7));
  assert.equal(feedbackVisit(first.state, day(.5)).state, first.state);
  assert.equal(feedbackVisit(first.state, day(20)).show, false);
  const second = feedbackVisit(first.state, day(2));
  assert.equal(feedbackVisit(second.state, day(6)).show, false);
  const prompt = feedbackVisit(second.state, day(7), () => 0);
  assert.equal(prompt.show, true);
  assert.equal(prompt.state.active_days, 0);
  assert.deepEqual(prompt.state.next_prompt, day(37));
  assert.equal(feedbackVisit(prompt.state, day(7)).show, false);
  const active = feedbackVisit(feedbackVisit(prompt.state, day(8)).state, day(9));
  assert.equal(feedbackVisit(active.state, day(36.99)).show, false);
  assert.equal(feedbackVisit(active.state, day(37)).show, true);
});

test('random scheduling is bounded and persisted', () => {
  const first = feedbackVisit(null, day(0), () => .999);
  assert.deepEqual(first.state.next_prompt, day(14));
  const second = feedbackVisit(first.state, day(1));
  assert.deepEqual(second.state.next_prompt, day(14));
  assert.deepEqual(feedbackVisit(second.state, day(14), () => .999).state.next_prompt, day(51));
});

test('visits and voluntary feedback are scoped to one account', async () => {
  const rows = new Map();
  const q = {
    one: async (_sql: string, [id]: string[]) => rows.get(id) ?? null,
    query: async (sql: string, [id, last_visit, active_days, next_prompt]: unknown[]) => {
      if (sql.startsWith('insert')) rows.set(id, { last_visit, active_days, next_prompt });
      return [];
    }
  } as unknown as Queryable;
  const db = { tx: async (fn: (q: Queryable) => Promise<unknown>) => fn(q) } as Db;
  for (const id of ['one', 'two']) {
    await claimFeedbackPrompt(db, id, day(0));
    await claimFeedbackPrompt(db, id, day(1));
  }
  await feedbackSent(q, 'one', day(2));
  assert.equal((await claimFeedbackPrompt(db, 'one', day(16))).show, false);
  assert.equal((await claimFeedbackPrompt(db, 'two', day(16))).show, true);
  assert.equal((await claimFeedbackPrompt(db, 'two', day(16))).show, false);
});

test('HTTP: concurrent visits and suggestions, staff queue, isolation and reply', async () => {
  const { setup, ok } = await import('./helpers.ts');
  const t = await setup();
  try {
    const admin = await t.login('+79990000001');
    const customer = await t.login('+79997770001');
    const other = await t.login('+79997770002');
    const visit = async () => ok(await t.api('POST', '/api/support/feedback-visit', {}, customer.token)).show;
    assert.equal(await visit(), false);
    t.clock.advance(86400);
    assert.equal(await visit(), false);
    t.clock.advance(14 * 86400);
    assert.equal((await Promise.all([visit(), visit()])).filter(Boolean).length, 1);
    const payload = {reportKey:'ae654e75-2b68-4f15-9fd8-ecd77e003417', text:'Удобнее выбирать машину по номеру'};
    const submit = async () => ok(await t.api('POST','/api/support/suggestions',payload,customer.token));
    const [first, retry] = await Promise.all([submit(), submit()]);
    assert.equal(first.id, retry.id);
    assert.equal(retry.messages.length, 1);
    assert.equal((await t.api('POST','/api/support/suggestions',{...payload,text:'Другой текст'},customer.token)).status,409);
    const thread = '/api/support/' + first.id;
    assert.notEqual((await t.api('GET',thread,undefined,other.token)).status,200);
    const queue = ok(await t.api('GET','/api/admin/support',undefined,admin.token));
    assert.equal(queue.filter((item: any) => item.topic === 'Предложение по TrakSOS').length,1);
    ok(await t.api('POST',thread+'/messages',{body:'Спасибо за предложение'},admin.token));
    assert.equal(ok(await t.api('GET',thread,undefined,customer.token)).messages.length,2);
    const afterStaffReply=await submit();
    assert.equal(afterStaffReply.id,first.id);
    assert.equal(afterStaffReply.messages.length,2);
    assert.equal((await t.api('POST','/api/support/feedback-visit',{},admin.token)).body.show,false);
    assert.equal((await t.api('POST','/api/support/feedback-visit',{})).status,401);
  } finally { await t.close(); }
});
