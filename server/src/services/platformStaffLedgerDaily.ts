import type {Queryable} from '../db/index.ts';
import {bad} from '../http/router.ts';

export const staffLedgerWindows=['7d','30d','month'] as const;
export type StaffLedgerWindow=typeof staffLedgerWindows[number];
export function parseStaffLedgerWindow(value:unknown):StaffLedgerWindow{
  const w=staffLedgerWindows.find(x=>x===value);if(!w)throw bad('invalid_ledger_window');return w;
}
type DailyInput={from:string;to:string;rows:unknown};
type Day={day:string;entries:string;positive:string;negative:string;net:string;platformNet:string};
const invalid=():never=>{throw Error('staff daily ledger unavailable');};
const unsigned=(v:unknown):bigint=>typeof v==='string'&&/^(0|[1-9]\d{0,29})$/.test(v)?BigInt(v):invalid();
const signed=(v:unknown):bigint=>typeof v==='string'&&/^(0|-?[1-9]\d{0,29})$/.test(v)?BigInt(v):invalid();
function dayTime(v:unknown){
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return invalid();
  const t=new Date(v+'T00:00:00.000Z');
  if(!Number.isFinite(t.getTime())||t.toISOString().slice(0,10)!==v)return invalid();
  return t.getTime();
}
const msDay=86400000;
export function projectStaffLedgerDaily(input:DailyInput,window:StaffLedgerWindow){
  const from=dayTime(input.from),to=dayTime(input.to),length=(to-from)/msDay;
  if(window==='7d'?length!==7:window==='30d'?length!==30:window==='month'?
    (length<28||length>31||!input.from.endsWith('-01')||!input.to.endsWith('-01')):true)return invalid();
  if(!Array.isArray(input.rows)||input.rows.length!==length)return invalid();
  let entries=0n,positive=0n,negative=0n,net=0n,platformNet=0n,daysWithEntries=0;
  const rows:Day[]=input.rows.map((raw:unknown,i:number)=>{
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return invalid();
    const v=raw as Record<string,unknown>,keys=['day','entries','positive','negative','net','platformNet'];
    if(Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))return invalid();
    const day=new Date(from+i*msDay).toISOString().slice(0,10);
    if(v.day!==day)return invalid();
    const n=unsigned(v.entries),p=unsigned(v.positive),m=unsigned(v.negative),s=signed(v.net),f=signed(v.platformNet);
    if(p-m!==s||f>p||f< -m||(n===0n&&(p!==0n||m!==0n)))return invalid();
    entries+=n;positive+=p;negative+=m;net+=s;platformNet+=f;if(n>0n)daysWithEntries++;
    return {day,entries:n.toString(),positive:p.toString(),negative:m.toString(),net:s.toString(),platformNet:f.toString()};
  });
  return {role:'accountant' as const,window,timezone:'Europe/Moscow' as const,source:'ledger_entries' as const,
    coverage:'external_unverified' as const,unit:'kopecks' as const,period:{from:input.from,to:input.to},
    totals:{entries:entries.toString(),positive:positive.toString(),negative:negative.toString(),net:net.toString(),platformNet:platformNet.toString(),daysWithEntries},rows};
}
export async function readStaffLedgerDaily(q:Queryable,window:StaffLedgerWindow){
  // Calendar days, not rolling hours; the server's one statement determines
  // both boundaries. Only indexed timestamp range predicates touch the ledger.
  const input=await q.one<DailyInput>(`with clock as (
    select (statement_timestamp() at time zone 'Europe/Moscow')::date as today
  ), bounds as (
    select case $1::text when '7d' then today-7 when '30d' then today-30
      else (date_trunc('month',today::timestamp)-interval '1 month')::date end as start_day,
      case when $1='month' then date_trunc('month',today::timestamp)::date else today end as stop_day from clock
  ), days as (
    select b.start_day+n as day from bounds b cross join lateral generate_series(0,b.stop_day-b.start_day-1) n
  ), grouped as (
    select (l.created_at at time zone 'Europe/Moscow')::date as day,count(*)::text as entries,
      coalesce(sum(l.amount::numeric) filter(where l.amount>0),0)::text as positive,
      coalesce(-sum(l.amount::numeric) filter(where l.amount<0),0)::text as negative,
      coalesce(sum(l.amount::numeric),0)::text as net,
      coalesce(sum(l.amount::numeric) filter(where l.account='platform'),0)::text as "platformNet"
    from ledger_entries l cross join bounds b
    where l.created_at >= (b.start_day::timestamp at time zone 'Europe/Moscow')
      and l.created_at < (b.stop_day::timestamp at time zone 'Europe/Moscow')
    group by (l.created_at at time zone 'Europe/Moscow')::date
  ), projected as (
    select to_char(d.day,'YYYY-MM-DD') as day,coalesce(g.entries,'0') as entries,
      coalesce(g.positive,'0') as positive,coalesce(g.negative,'0') as negative,
      coalesce(g.net,'0') as net,coalesce(g."platformNet",'0') as "platformNet"
    from days d left join grouped g on g.day=d.day
  )
  select to_char(b.start_day,'YYYY-MM-DD') as "from",to_char(b.stop_day,'YYYY-MM-DD') as "to",
    coalesce((select jsonb_agg(to_jsonb(p) order by p.day) from projected p),'[]'::jsonb) as rows from bounds b`,[parseStaffLedgerWindow(window)]);
  if(!input)return invalid();
  return projectStaffLedgerDaily(input,window);
}
