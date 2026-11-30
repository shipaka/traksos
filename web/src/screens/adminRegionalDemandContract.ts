import type {RegionalDemandReport} from './adminRegionalDemandReport.tsx';

export type RegionalScope=RegionalDemandReport['configuration']&{scopeHash:string;pointId:string;region:string;zone:string;service:string};
export type ReportPeriod={from:string;until:string};
const obj=(x:unknown):Record<string,any>=>{
  if(!x||typeof x!=='object'||Array.isArray(x))throw Error('Некорректный ответ сервера');
  return x as Record<string,any>;
};
const require=(ok:unknown)=>{if(!ok)throw Error('Некорректный или устаревший ответ сервера');};
const id=(x:unknown)=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(x);
const str=(x:unknown)=>typeof x==='string'&&x.length>0&&x.length<=100;
const nullable=(x:unknown)=>x===null||str(x);
const count=(x:unknown)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const pos=(x:unknown)=>count(x)&&Number(x)>0;
const finite=(x:unknown)=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
const utc=(x:unknown)=>{
  if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x))return false;
  const d=new Date(x);
  return Number.isFinite(+d)&&d.toISOString()===x;
};
function scope(raw:unknown):RegionalScope{
  const x=obj(raw),review=obj(x.review);
  require(id(x.scopeId)&&id(x.pointId)&&['spb','lo'].includes(x.region)&&str(x.zone)&&
    ['electric','air','autonomy','tyre','hydraulics','diag','tow'].includes(x.service)&&
    typeof x.scopeHash==='string'&&/^[a-f0-9]{64}$/.test(x.scopeHash)&&
    [300,600,900,1800,3600].includes(x.cadenceSeconds)&&nullable(x.brand)&&nullable(x.cargo)&&
    typeof x.groupTrip==='boolean'&&finite(x.radiusKm)&&x.radiusKm>0&&x.radiusKm<=1000&&
    pos(x.maxLocationAgeMs)&&count(x.cashDebtLimit)&&pos(review.minRecordedAbsences)&&
    pos(review.minObservedBuckets)&&pos(review.minZeroNearbyBuckets)&&review.minZeroNearbyBuckets<=review.minObservedBuckets);
  return x as RegionalScope;
}
export function validateRegionalScopes(raw:unknown):RegionalScope[]{
  const x=obj(raw);
  require(Array.isArray(x.scopes)&&x.scopes.length<=32);
  const rows=(x.scopes as unknown[]).map(scope);
  require(new Set(rows.map(s=>s.scopeId)).size===rows.length&&new Set(rows.map(s=>s.scopeHash)).size===rows.length);
  return rows;
}
export function regionalPeriod(from:string,until:string,cadence:number):ReportPeriod{
  const parse=(s:string)=>{
    if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s))throw Error('Укажите обе границы периода в UTC');
    const iso=s+':00.000Z';
    if(!utc(iso))throw Error('Некорректная дата');
    return iso;
  };
  const a=parse(from),b=parse(until),start=Date.parse(a),end=Date.parse(b);
  if(![300,600,900,1800,3600].includes(cadence)||end<=start||end-start>30*86400000||
    start%(cadence*1000)!==0||end%(cadence*1000)!==0)throw Error('Период до 30 суток; границы кратны интервалу наблюдений');
  return {from:a,until:b};
}
const scopeKeys=['scopeId','scopeHash','pointId','region','zone','service','cadenceSeconds','brand','cargo','groupTrip','radiusKm','maxLocationAgeMs','cashDebtLimit'] as const;
const reviewKeys=['minRecordedAbsences','minObservedBuckets','minZeroNearbyBuckets'] as const;
export function validateRegionalReport(raw:unknown,expected:RegionalScope,period:ReportPeriod):RegionalDemandReport{
  const x=obj(raw),cfg=scope(x.configuration),demand=obj(x.demand),supply=obj(x.supply),review=obj(x.review);
  require(scopeKeys.every(k=>cfg[k]===expected[k])&&reviewKeys.every(k=>cfg.review[k]===expected.review[k])&&
    x.coverage==='partial'&&utc(x.asOf)&&Date.parse(x.asOf)>=Date.parse(period.until)&&
    x.region===expected.region&&x.zone===expected.zone&&x.service===expected.service&&x.pointId===expected.pointId&&
    review.regionalAdequacy==='not_assessed'&&review.regionalShortage==='not_confirmed'&&supply.scope==='fixed_point_all_hours');
  for(const shift of ['day','night'] as const){
    const c=obj(demand[shift]),s=obj(c.scope),f=obj(review[shift]);
    require(s.region===expected.region&&s.zone===expected.zone&&s.service===expected.service&&s.night===(shift==='night')&&
      s.from===period.from&&s.until===period.until);
    if(c.counts===null){
      require(c.coverage==='unavailable'&&['cohort_limit','non_production_or_unknown'].includes(c.reason)&&
        f.state==='unavailable'&&f.recordedAbsences===null);
    }else{
      const n=obj(c.counts),a=obj(n.absence);
      const reasons=['not_connected','temporarily_unavailable','no_response','offers_withdrawn','unknown'];
      const keys=['total','dispatched','awaitingOwner','cancelled','completed','other'];
      require(c.coverage==='partial'&&c.reason==='stored_creation_cohort_only'&&keys.every(k=>count(n[k]))&&reasons.every(k=>count(a[k]))&&
        n.total<=5000&&n.dispatched<=n.total&&n.total===n.awaitingOwner+n.cancelled+n.completed+n.other+reasons.reduce((t,k)=>t+a[k],0));
      const recorded=a.not_connected+a.temporarily_unavailable;
      require(f.recordedAbsences===recorded&&f.state===(recorded>=expected.review.minRecordedAbsences?'review_recorded_absences':'below_review_threshold'));
    }
  }
  const pf=obj(review.pointHistory),h=supply.history;
  if(h===null)require(pf.state==='insufficient_samples'&&pf.incomplete===true);
  else{
    const a=obj(h),n=(Date.parse(period.until)-Date.parse(period.from))/(expected.cadenceSeconds*1000);
    require(a.scopeHash===expected.scopeHash&&a.coverage==='partial'&&a.expectedBuckets===n&&
      ['expectedBuckets','observedBuckets','unavailableBuckets','missingBuckets','zeroNearbyBuckets'].every(k=>count(a[k]))&&
      a.observedBuckets+a.unavailableBuckets+a.missingBuckets===n&&a.zeroNearbyBuckets<=a.observedBuckets);
    require(a.observedBuckets===0?[a.minNearby,a.maxNearby,a.meanNearby].every(v=>v===null):
      count(a.minNearby)&&count(a.maxNearby)&&finite(a.meanNearby)&&a.minNearby<=a.meanNearby&&a.meanNearby<=a.maxNearby);
    require(pf.incomplete===(a.missingBuckets>0||a.unavailableBuckets>0)&&pf.state===
      (a.observedBuckets<expected.review.minObservedBuckets?'insufficient_samples':
        a.zeroNearbyBuckets>=expected.review.minZeroNearbyBuckets?'review_zero_point_samples':'below_review_threshold'));
  }
  return x as RegionalDemandReport;
}
