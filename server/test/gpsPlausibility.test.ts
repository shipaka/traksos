import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plausibleGpsStep, validGpsCaptureTime } from '../src/domain/geo.ts';

const now = new Date('2026-11-16T12:00:00.000Z');
const origin = { lat: 59.9343, lng: 30.3351, at: new Date(now.getTime() - 10_000) };

test('GPS sanity filter rejects invalid coordinates and impossible jumps', () => {
  assert.equal(plausibleGpsStep(null, { lat: NaN, lng: 30 }, now), false);
  assert.equal(plausibleGpsStep(null, { lat: 91, lng: 30 }, now), false);
  assert.equal(plausibleGpsStep(origin, { lat: 55.7558, lng: 37.6173 }, now), false);
  assert.equal(plausibleGpsStep(origin, { lat: 59.9344, lng: 30.3352 }, now), true);
});

test('GPS filter tolerates realistic travel and long offline gaps', () => {
  assert.equal(plausibleGpsStep(origin, { lat: 59.938, lng: 30.3351 }, now), true);
  assert.equal(plausibleGpsStep({ ...origin, at: new Date(now.getTime() - 20 * 60_000) },
    { lat: 60.5, lng: 30.5 }, now), true);
  assert.equal(plausibleGpsStep({ ...origin, at: new Date(now.getTime() + 10_000) },
    { lat: 59.9343, lng: 30.3351 }, now), false);
});

test('plausible GPS points do not prove route progress or arrival', () => {
  assert.equal(plausibleGpsStep(null, { lat: 59.9343, lng: 30.3351 }, now), true);
  // No financial decision is made by this filter.
});


test('optional GPS capture time accepts bounded latency and skew, never old or malformed timestamps',()=>{
  const ms=now.getTime();
  for(const at of [undefined,ms,ms-90_000,ms+30_000])assert.equal(validGpsCaptureTime(at,now),true);
  for(const at of [ms-90_001,ms+30_001,0,-1,NaN,Infinity,ms+.5])assert.equal(validGpsCaptureTime(at,now),false);
  assert.equal(validGpsCaptureTime(ms,new Date(NaN)),false);
});


test('capture watermark rejects duplicate or older timestamped fixes; legacy requests remain compatible',()=>{
  const ms=now.getTime();
  assert.equal(validGpsCaptureTime(ms,now,ms),false);
  assert.equal(validGpsCaptureTime(ms-1,now,ms),false);
  assert.equal(validGpsCaptureTime(ms+1,now,ms),true);
  assert.equal(validGpsCaptureTime(undefined,now,ms),true);
  assert.equal(validGpsCaptureTime(ms,now,NaN),false);
});
