import { test } from 'node:test';
import assert from 'node:assert/strict';
import { earlySpread, nextAuthDue, retryDelay } from '../src/realtime/authSchedule.ts';

test('spread advances but never postpones the periodic deadline', () => {
  assert.equal(earlySpread(30_000, 6000, 0), 30_000);
  assert.equal(earlySpread(30_000, 6000, 0.999999), 24_000);
  assert.equal(earlySpread(30_000, 0, 0.999999), 30_000);
  for (let i=0;i<1000;i++) {
    const delay=earlySpread(30_000,6000,i/1000);
    assert.ok(delay>=24_000 && delay<=30_000);
  }
});

test('invalid schedule inputs are rejected', () => {
  for (const [period, spread, sample] of [[0,0,0],[10,10,0],[10,-1,0],[10,2,1],[10,2,NaN],[10,0.5,0]])
    assert.throws(()=>earlySpread(period,spread,sample),RangeError);
});

test('next due remains anchored to prior scheduled cycle, not query duration', () => {
  assert.equal(nextAuthDue(1000,1200,1000),2000);
  assert.equal(nextAuthDue(1000,4500,1000),4500);
});

test('retry delay cannot extend the busy window or authorization deadline', () => {
  assert.equal(retryDelay(1000,6000,1250,0),25);
  assert.equal(retryDelay(1000,6000,1250,0.999999),75);
  assert.equal(retryDelay(1245,6000,1250,0.9),5);
  assert.equal(retryDelay(1245,1248,1250,0.9),3);
  assert.equal(retryDelay(1250,6000,1250,0),null);
  assert.equal(retryDelay(1251,1250,1300,0),null);
});
