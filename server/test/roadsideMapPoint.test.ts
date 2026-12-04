import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validMapPoint, mapBounds, mapPositionFreshness } from '../../web/src/screens/roadsideMapPoint.ts';

test('map bounds retain valid local geometry', () => {
  assert.equal(mapBounds({lat:59,lng:30}), '29.971000,58.986000,30.029000,59.014000');
});

test('bounds stay geographic at all four corners and still contain the point', () => {
  for (const lat of [-90,90]) for (const lng of [-180,180]) {
    const [west,south,east,north] = mapBounds({lat,lng}).split(',').map(Number);
    assert.ok(west >= -180 && east <= 180 && south >= -90 && north <= 90);
    assert.ok(west <= lng && lng <= east && south <= lat && lat <= north);
    assert.ok(west < east && south < north);
  }
});

test('invalid coordinates are rejected rather than sent to a map provider', () => {
  for (const point of [{lat:NaN,lng:0},{lat:0,lng:Infinity},{lat:91,lng:0},{lat:0,lng:-181}]) {
    assert.equal(validMapPoint(point),false);
    assert.throws(()=>mapBounds(point),RangeError);
  }
  assert.equal(validMapPoint(null),false);
  assert.equal(validMapPoint({lat:0,lng:0}),true);
});

test('freshness has explicit age, missing and invalid states', () => {
  const now=1_800_000_000_000;
  assert.equal(mapPositionFreshness(null,now),'not_timestamped');
  assert.equal(mapPositionFreshness(now-120_000,now),'fresh');
  assert.equal(mapPositionFreshness(now-120_001,now),'stale');
  assert.equal(mapPositionFreshness(now+30_000,now),'fresh');
  assert.equal(mapPositionFreshness(now+30_001,now),'invalid');
  for(const time of [NaN,Infinity,-1,0]) assert.equal(mapPositionFreshness(time,now),'invalid');
});
