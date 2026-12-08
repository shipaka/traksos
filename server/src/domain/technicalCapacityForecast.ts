// #336: conservative, conditional linear capacity estimate. This is not a
// probability, a guarantee, an approved threshold, or an automatic action.
// Caller supplies one resource/configuration series; reset it on resource changes.
export type CapacityReading={atMs:number;value:number|null};
export interface CapacityForecastPolicy {
  direction:'high'|'low';
  threshold:number;
  windowMs:number;
  minSamples:number;
  minSpanMs:number;
  maxAgeMs:number;
  maxGapMs:number;
  minFitR2:number;
  minDirectionalFraction:number;
  maxHorizonMs:number;
}
type UnavailableReason='invalid_samples'|'missing'|'stale'|'insufficient_history'|
  'no_directional_trend'|'unstable_trend'|'outside_horizon'|'estimate_elapsed';
export type CapacityForecast =
  | {kind:'unavailable';reason:UnavailableReason}
  | {kind:'threshold_reached';observed:number;observedAtMs:number;threshold:number}
  | {kind:'conditional_estimate';observed:number;observedAtMs:number;threshold:number;
      samples:number;spanMs:number;fitR2:number;directionalFraction:number;
      estimatedThresholdAtMs:number;remainingMs:number};
const validMs=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const unavailable=(reason:UnavailableReason):CapacityForecast=>({kind:'unavailable',reason});
function validate(p:CapacityForecastPolicy,nowMs:number){
  if(!validMs(nowMs)||!['high','low'].includes(p.direction)||!Number.isFinite(p.threshold)||p.threshold<0||
    ![p.windowMs,p.minSpanMs,p.maxAgeMs,p.maxGapMs,p.maxHorizonMs].every(v=>validMs(v)&&v>0)||
    p.minSpanMs>p.windowMs||!Number.isSafeInteger(p.minSamples)||p.minSamples<6||p.minSamples>10000||
    !Number.isFinite(p.minFitR2)||p.minFitR2<=0||p.minFitR2>1||
    !Number.isFinite(p.minDirectionalFraction)||p.minDirectionalFraction<=0.5||p.minDirectionalFraction>1)
    throw new RangeError('invalid capacity forecast policy');
}
type Point={x:number;y:number};
function fit(points:readonly Point[]){
  const n=points.length;
  const mx=points.reduce((a,p)=>a+p.x,0)/n;
  const my=points.reduce((a,p)=>a+p.y,0)/n;
  let xx=0,yy=0,xy=0;
  for(const p of points){
    const x=p.x-mx,y=p.y-my;xx+=x*x;yy+=y*y;xy+=x*y;
  }
  if(!(xx>0&&yy>0))return null;
  const slope=xy/xx;
  const r2=Math.min(1,(xy/Math.sqrt(xx)/Math.sqrt(yy))**2);
  return Number.isFinite(slope)&&Number.isFinite(r2)?{slope,r2}:null;
}
export function forecastTechnicalCapacity(readings:readonly CapacityReading[],
  p:CapacityForecastPolicy,nowMs:number):CapacityForecast{
  validate(p,nowMs);
  if(readings.length>10000)return unavailable('invalid_samples');
  for(let i=0;i<readings.length;i++){
    const r=readings[i]!;
    if(!validMs(r.atMs)||r.atMs>nowMs||(i>0&&r.atMs<=readings[i-1]!.atMs)||
       (r.value!==null&&(!Number.isFinite(r.value)||r.value<0)))return unavailable('invalid_samples');
  }
  const last=readings[readings.length-1];
  if(!last||last.value===null)return unavailable('missing');
  if(nowMs-last.atMs>p.maxAgeMs)return unavailable('stale');
  const sign=p.direction==='high'?1:-1;
  if(sign*(last.value-p.threshold)>=0)
    return {kind:'threshold_reached',observed:last.value,observedAtMs:last.atMs,threshold:p.threshold};
  const suffix:{atMs:number;value:number}[]=[];
  for(let i=readings.length-1;i>=0;i--){
    const r=readings[i]!;
    if(r.value===null||last.atMs-r.atMs>p.windowMs||
       (suffix.length>0&&suffix[suffix.length-1]!.atMs-r.atMs>p.maxGapMs))break;
    suffix.push({atMs:r.atMs,value:r.value});
  }
  suffix.reverse();
  const start=suffix[0]!.atMs,spanMs=last.atMs-start;
  if(suffix.length<p.minSamples||spanMs<p.minSpanMs)return unavailable('insufficient_history');
  const scale=Math.max(p.threshold,...suffix.map(r=>r.value));
  if(!(scale>0))return unavailable('no_directional_trend');
  const points=suffix.map(r=>({x:(r.atMs-start)/spanMs,y:r.value/scale}));
  let forward=0;
  for(let i=1;i<points.length;i++)if(sign*(points[i]!.y-points[i-1]!.y)>0)forward++;
  const directionalFraction=forward/(points.length-1);
  const model=fit(points);
  if(!model||sign*model.slope<=0||directionalFraction<p.minDirectionalFraction)
    return unavailable('no_directional_trend');
  const half=Math.floor(points.length/2);
  const early=fit(points.slice(0,half)),late=fit(points.slice(half));
  if(!early||!late||sign*early.slope<=0||sign*late.slope<=0||
    Math.min(model.r2,early.r2,late.r2)<p.minFitR2)return unavailable('unstable_trend');
  // Anchor at the last actual reading. Use the slowest observed trend across
  // the full and two half windows; this is a heuristic, not a confidence bound.
  const slope=Math.min(sign*model.slope,sign*early.slope,sign*late.slope);
  const distance=sign*(p.threshold/scale-last.value/scale);
  const offsetMs=Math.ceil(distance/slope*spanMs);
  if(!Number.isSafeInteger(offsetMs)||offsetMs<=0||offsetMs>Math.min(p.maxHorizonMs,spanMs))
    return unavailable('outside_horizon');
  const estimatedThresholdAtMs=last.atMs+offsetMs;
  if(!Number.isSafeInteger(estimatedThresholdAtMs))return unavailable('outside_horizon');
  if(estimatedThresholdAtMs<=nowMs)return unavailable('estimate_elapsed');
  return {kind:'conditional_estimate',observed:last.value,observedAtMs:last.atMs,threshold:p.threshold,
    samples:suffix.length,spanMs,fitR2:model.r2,directionalFraction,
    estimatedThresholdAtMs,remainingMs:estimatedThresholdAtMs-nowMs};
}
