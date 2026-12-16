import test from 'node:test';
import assert from 'node:assert/strict';
import {syncShopOfflineIndexes} from '../src/shopOfflineSyncResult.ts';

const summary = (overrides = {}) => ({
  added: 3, removed: 1, total: 10, complete: true, unchanged: false, incremental: true, ...overrides
});
const fail = async () => { throw new Error('network'); };
const success = async () => summary();

test('first index failure does not block the reference index', async () => {
  let called = 0;
  const message = await syncShopOfflineIndexes(fail, async () => { called++; return summary(); });
  assert.equal(called, 1);
  assert.match(message, /Товары: не удалось завершить/);
  assert.match(message, /Справочные номера: обработано 3, удалено 1/);
  assert.match(message, /Нажмите ещё раз/);
});
test('second index failure preserves confirmed product result', async () => {
  const message = await syncShopOfflineIndexes(success, fail);
  assert.match(message, /Товары: обработано 3, удалено 1/);
  assert.match(message, /Справочные номера: не удалось завершить/);
  assert.match(message, /Нажмите ещё раз/);
});
test('both failures never claim freshness or success', async () => {
  const message = await syncShopOfflineIndexes(fail, fail);
  assert.equal((message.match(/не удалось завершить/g) || []).length, 2);
  assert.doesNotMatch(message, /актуален|обработано/);
});
test('bounded partial transfer asks to continue', async () => {
  const message = await syncShopOfflineIndexes(async () => summary({complete:false}), success);
  assert.match(message, /не завершено/);
  assert.match(message, /Нажмите ещё раз/);
});
test('both confirmed unchanged indexes report freshness', async () => {
  const unchanged = async () => summary({added:0, removed:0, unchanged:true});
  assert.equal(await syncShopOfflineIndexes(unchanged, unchanged), 'Локальный каталог уже актуален');
});
test('both finished updates give separate counts without retry', async () => {
  const message = await syncShopOfflineIndexes(success, async () => summary({added:8,removed:2}));
  assert.match(message, /Товары: обработано 3, удалено 1/);
  assert.match(message, /Справочные номера: обработано 8, удалено 2/);
  assert.doesNotMatch(message, /Нажмите ещё раз/);
});
