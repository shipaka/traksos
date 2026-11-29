import type {Db} from '../db/index.ts';
import type {Surface,Platform} from './analyticsIngestion.ts';

export interface ObservationPeriod {
  from:Date;
  to:Date;
  surface?:Surface;
  platform?:Platform;
}
const surfaces=new Set<Surface>(['public_home','workspace']);
const platforms=new Set<Platform>(['desktop_web','mobile_web','android']);
const metricKeys=['events','sessions','chains','views','clicks','searches','cards','forms','calls','view_chains','interest_chains','search_chains','probable_request_chains'] as const;
type Metric=typeof metricKeys[number];
type DbRow={service_id:string}&Record<Metric,string>;
type Counts=Record<Metric,number>;

function asCount(value:string):number{
  if(!/^\d+$/.test(value)) throw new Error('Invalid observation count');
  const n=Number(value);
  if(!Number.isSafeInteger(n)) throw new Error('Observation count exceeds safe range');
  return n;
}
function validate(p:ObservationPeriod){
  const from=p.from.getTime(),to=p.to.getTime();
  if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from||to-from>90*86400000)
    throw new Error('Invalid observation report period (maximum 90 days)');
  if(p.surface!==undefined&&!surfaces.has(p.surface)) throw new Error('Invalid surface');
  if(p.platform!==undefined&&!platforms.has(p.platform)) throw new Error('Invalid platform');
}

/** Internal-only report. No authenticated route or export exists yet.
 * Client-side observations cannot certify completed orders, provider availability,
 * real people, or lost orders. Do not publish or export small groups before a
 * disclosure policy is applied. The report has no cross-service session total.
 */
export class AnalyticsObservationReport {
  constructor(private db:Db){}
  async summarize(p:ObservationPeriod){
    validate(p);
    // Half-open period; all counts and distinct-session denominators use the
    // same filtered event population. Chains can appear in separate periods.
    const rows=await this.db.query<DbRow>(`
      with selected as (
        select service_id,session_key,chain_key,event_kind
        from analytics_observations
        where received_at >= $1 and received_at < $2
          and ($3::text is null or surface=$3)
          and ($4::text is null or platform=$4)
      ), per_chain as (
        select service_id,session_key,chain_key,
          count(*) as events,
          count(*) filter(where event_kind='view') as views,
          count(*) filter(where event_kind='click') as clicks,
          count(*) filter(where event_kind='search_start') as searches,
          count(*) filter(where event_kind='card_open') as cards,
          count(*) filter(where event_kind='form_start') as forms,
          count(*) filter(where event_kind='call_attempt') as calls,
          max(case event_kind
            when 'view' then 1 when 'click' then 2 when 'card_open' then 2
            when 'search_start' then 3 when 'form_start' then 4
            when 'call_attempt' then 4 end) as stage
        from selected group by service_id,session_key,chain_key
      )
      select service_id,
        sum(events)::text as events,count(distinct session_key)::text as sessions,
        count(*)::text as chains,sum(views)::text as views,
        sum(clicks)::text as clicks,sum(searches)::text as searches,
        sum(cards)::text as cards,sum(forms)::text as forms,sum(calls)::text as calls,
        count(*) filter(where stage=1)::text as view_chains,
        count(*) filter(where stage=2)::text as interest_chains,
        count(*) filter(where stage=3)::text as search_chains,
        count(*) filter(where stage=4)::text as probable_request_chains
      from per_chain group by service_id order by service_id
    `,[p.from.toISOString(),p.to.toISOString(),p.surface??null,p.platform??null]);
    return {
      methodology:'observations-v1' as const,
      from:p.from.toISOString(),toExclusive:p.to.toISOString(),timezone:'UTC' as const,
      surface:p.surface??null,platform:p.platform??null,
      hasObservations:rows.length>0,
      businessOutcomesMeasured:false as const,
      rows:rows.map(row=>{
        const counts=Object.fromEntries(metricKeys.map(k=>[k,asCount(row[k])])) as Counts;
        return {serviceId:row.service_id,...counts};
      }),
    };
  }
}
