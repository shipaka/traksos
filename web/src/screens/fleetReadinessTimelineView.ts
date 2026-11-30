export type TimelineRequest={organizationId:string;vehicleId:string;fromMs:number;toMs:number};
const labels={ready:'Подтверждённая готовность',down:'Подтверждённый простой',unknown:'Нет подтверждённых данных',
  conflict:'Противоречивые наблюдения',outside_fleet:'Вне состава парка'} as const;
export const readinessSpanLabels=labels;
export type Span={fromMs:number;toMs:number;state:keyof typeof labels};
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uint=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
const stamp=(n:unknown):n is number=>uint(n)&&n<=8640000000000000;
const samePeriod=(v:unknown,r:TimelineRequest)=>rec(v)&&v.fromMs===r.fromMs&&v.toMs===r.toMs;
export function decodeReadinessTimeline(raw:unknown,r:TimelineRequest){
  if(!stamp(r.fromMs)||!stamp(r.toMs)||r.toMs<=r.fromMs||r.toMs-r.fromMs>31*86400000||
    !rec(raw)||!rec(raw.scope)||raw.scope.organizationId!==r.organizationId||raw.scope.vehicleId!==r.vehicleId||
    !samePeriod(raw.scope.period,r))return null;
  if(raw.status==='unavailable'){
    if(raw.timeline!==null||!['historical_source_unavailable','timeline_limit'].includes(String(raw.reason)))return null;
    return {status:'unavailable' as const,timeline:null};
  }
  if(raw.status!=='available'||raw.reason!==null||!rec(raw.timeline))return null;
  const t=raw.timeline;
  if(t.vehicleId!==r.vehicleId||!samePeriod(t.period,r)||t.roadworthinessAssessed!==false||
    !Array.isArray(t.spans)||t.spans.length<1||t.spans.length>2000||!rec(t.summary))return null;
  const summary=t.summary;
  const spans:Span[]=[],durations={ready:0,down:0,unknown:0,conflict:0,outside_fleet:0};
  let cursor=r.fromMs;
  for(const s of t.spans){
    if(!rec(s)||s.fromMs!==cursor||!stamp(s.toMs)||s.toMs<=cursor||s.toMs>r.toMs||
      typeof s.state!=='string'||!Object.prototype.hasOwnProperty.call(labels,s.state))return null;
    const state=s.state as Span['state'];if(spans[spans.length-1]?.state===state)return null;
    spans.push({fromMs:cursor,toMs:s.toMs,state});durations[state]+=s.toMs-cursor;cursor=s.toMs;
  }
  const known=durations.ready+durations.down,unknown=durations.unknown+durations.conflict,exposure=known+unknown;
  const ratio=(n:number,d:number)=>d===0?null:Math.round(n/d*10000)/100;
  const expected={exposureMs:exposure,readyMs:durations.ready,downMs:durations.down,unknownMs:unknown,conflictMs:durations.conflict,
    readinessPct:ratio(durations.ready,known),coveragePct:ratio(known,exposure)};
  if(cursor!==r.toMs||exposure===0||Object.entries(expected).some(([k,v])=>summary[k]!==v))return null;
  return {status:'available' as const,timeline:{spans,summary:expected}};
}
