import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forecastTechnicalCapacity, type CapacityForecastPolicy, type CapacityReading } from '../src/domain/technicalCapacityForecast.ts';

const policy:CapacityForecastPolicy={direction:'high',threshold:90,windowMs:10000,minSamples:6,
  minSpanMs:5000,maxAgeMs:1000,maxGapMs:1500,minFitR2:0.95,minDirectionalFraction:0.8,maxHorizonMs:5000};
const readings=(values:(number|null)[]):CapacityReading[]=>values.map((value,i)=>({atMs:(i+1)*1000,value}));
test('stable rising trend yields bounded conditional threshold estimate anchored at actual reading',()=>{
  const r=forecastTechnicalCapacity(readings([10,20,30,40,50,60]),policy,6500);
  assert.equal(r.kind,'conditional_estimate');
  if(r.kind!=='conditional_estimate')return;
  assert.equal(r.samples,6);
  assert.equal(r.spanMs,5000);
  assert.ok(r.fitR2>=0.999);
  assert.ok(Math.abs(r.estimatedThresholdAtMs-9000)<=1);
  assert.ok(Math.abs(r.remainingMs-2500)<=1);
});
test('falling free-space trend uses low threshold and actual last observation',()=>{
  const r=forecastTechnicalCapacity(readings([100,90,80,70,60,50]),{...policy,direction:'low',threshold:20},6000);
  assert.equal(r.kind,'conditional_estimate');
  if(r.kind==='conditional_estimate')assert.ok(Math.abs(r.remainingMs-3000)<=1);
});
test('already observed threshold is a measurement, not a forecast',()=>{
  assert.deepEqual(forecastTechnicalCapacity(readings([91]),policy,1000),
    {kind:'threshold_reached',observed:91,observedAtMs:1000,threshold:90});
  assert.deepEqual(forecastTechnicalCapacity(readings([91]),policy,2001),{kind:'unavailable',reason:'stale'});
});
test('missing samples, discontinuities and short windows cannot be bridged',()=>{
  assert.deepEqual(forecastTechnicalCapacity(readings([10,20,30,40,50,null,60]),policy,7000),
    {kind:'unavailable',reason:'insufficient_history'});
  const gap=readings([10,20,30,40,50,60]).map((r,i)=>({...r,atMs:r.atMs+(i>=3?2000:0)}));
  assert.deepEqual(forecastTechnicalCapacity(gap,policy,8000),{kind:'unavailable',reason:'insufficient_history'});
  assert.deepEqual(forecastTechnicalCapacity(readings([10,20,30,40,50,60]),{...policy,windowMs:5000,maxGapMs:1500},8000),
    {kind:'unavailable',reason:'stale'});
  assert.deepEqual(forecastTechnicalCapacity(readings([10,20,30,40,50,null]),policy,6000),
    {kind:'unavailable',reason:'missing'});
});
test('flat, improving, step-change and inconsistent histories are not extrapolated',()=>{
  for(const values of [[30,30,30,30,30,30],[60,50,40,30,20,10],[10,10,10,60,60,60],[10,20,10,30,20,60]])
    assert.equal(forecastTechnicalCapacity(readings(values),policy,6000).kind,'unavailable');
  assert.deepEqual(forecastTechnicalCapacity(readings([1,2,11,12,13,21]),{...policy,threshold:25},6000),
    {kind:'unavailable',reason:'unstable_trend'});
});
test('forecast cannot exceed observed span or configured horizon, or survive elapsed estimate',()=>{
  const series=readings([10,20,30,40,50,60]);
  assert.deepEqual(forecastTechnicalCapacity(series,{...policy,threshold:150,maxHorizonMs:20000},6000),
    {kind:'unavailable',reason:'outside_horizon'});
  assert.deepEqual(forecastTechnicalCapacity(series,{...policy,maxHorizonMs:2000},6000),
    {kind:'unavailable',reason:'outside_horizon'});
  assert.deepEqual(forecastTechnicalCapacity(series,{...policy,threshold:61},6500),
    {kind:'unavailable',reason:'estimate_elapsed'});
});
test('rejects invalid future, duplicate, negative and nonfinite readings',()=>{
  for(const series of [
    readings([10,20,30,40,50,NaN]),readings([10,20,30,40,50,-1]),
    [{atMs:1000,value:10},{atMs:1000,value:20}], [{atMs:7000,value:20}]
  ])assert.deepEqual(forecastTechnicalCapacity(series,policy,6000),{kind:'unavailable',reason:'invalid_samples'});
  assert.throws(()=>forecastTechnicalCapacity([], {...policy,minSamples:2},6000),RangeError);
  assert.throws(()=>forecastTechnicalCapacity([], {...policy,minFitR2:0},6000),RangeError);
});
