import type {Queryable} from '../db/index.ts';

export const staffLedgerAccounts=['client','platform','performer','payout','provider_fee','other'] as const;
export const staffLedgerKinds=['payment','earning','fee','commission','payout','refund','cash_commission','cash_commission_paid','adjustment','other'] as const;
type Account=typeof staffLedgerAccounts[number];
type Kind=typeof staffLedgerKinds[number];
export type StaffLedgerRow={account:Account;kind:Kind;entries:string;positive:string;negative:string;net:string};
type LedgerInput={from:string;to:string;rows:unknown};
const invalid=():never=>{throw Error('staff ledger projection unavailable');};
const unsigned=(v:unknown):bigint=>typeof v==='string'&&/^(0|[1-9]\d{0,29})$/.test(v)?BigInt(v):invalid();
const signed=(v:unknown):bigint=>typeof v==='string'&&/^(0|-?[1-9]\d{0,29})$/.test(v)?BigInt(v):invalid();
function validPeriod(from:string,to:string){
  if(typeof from!=='string'||typeof to!=='string'||!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(from)||!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(to))return false;
  const y=Number(from.slice(0,4)),m=Number(from.slice(5,7));
  return to===String(y+(m===12?1:0)).padStart(4,'0')+'-'+String(m===12?1:m+1).padStart(2,'0')+'-01';
}
/** Finite categories only. No raw ledger identifiers, text, or arbitrary groups. */
export function projectStaffLedger(input:LedgerInput){
  if(!validPeriod(input.from,input.to)||!Array.isArray(input.rows)||input.rows.length>staffLedgerAccounts.length*staffLedgerKinds.length)return invalid();
  const seen=new Set<string>();
  let entries=0n,positive=0n,negative=0n,net=0n,otherEntries=0n;
  const rows:StaffLedgerRow[]=input.rows.map((raw:unknown)=>{
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return invalid();
    const v=raw as Record<string,unknown>;
    const keys=['account','kind','entries','positive','negative','net'];
    if(Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))return invalid();
    const account=staffLedgerAccounts.find(x=>x===v.account),kind=staffLedgerKinds.find(x=>x===v.kind);
    if(!account||!kind||seen.has(account+':'+kind))return invalid();
    seen.add(account+':'+kind);
    const n=unsigned(v.entries),p=unsigned(v.positive),m=unsigned(v.negative),s=signed(v.net);
    if(n===0n||p-m!==s)return invalid();
    entries+=n;positive+=p;negative+=m;net+=s;
    if(account==='other'||kind==='other')otherEntries+=n;
    return {account,kind,entries:n.toString(),positive:p.toString(),negative:m.toString(),net:s.toString()};
  });
  rows.sort((a,b)=>staffLedgerAccounts.indexOf(a.account)-staffLedgerAccounts.indexOf(b.account)||staffLedgerKinds.indexOf(a.kind)-staffLedgerKinds.indexOf(b.kind));
  return {role:'accountant' as const,period:{from:input.from,to:input.to},source:'ledger_entries' as const,unit:'kopecks' as const,
    totals:{entries:entries.toString(),positive:positive.toString(),negative:negative.toString(),net:net.toString(),otherEntries:otherEntries.toString()},rows};
}
export async function readStaffLedger(q:Queryable){
  // The caller already holds account, assignment and session locks. The
  // period and all groups are read by one statement, never a set of pages.
  const input=await q.one<LedgerInput>(`with bounds as (
    select date_trunc('month',statement_timestamp() at time zone 'UTC') as stop
  ), classified as (
    select case when l.account=any($1::text[]) then l.account else 'other' end as account,
      case when l.kind=any($2::text[]) then l.kind else 'other' end as kind,l.amount
    from ledger_entries l cross join bounds b
    where l.created_at >= ((b.stop-interval '1 month') at time zone 'UTC')
      and l.created_at < (b.stop at time zone 'UTC')
  ), grouped as (
    select account,kind,count(*)::text as entries,
      coalesce(sum(amount::numeric) filter(where amount>0),0)::text as positive,
      coalesce(-sum(amount::numeric) filter(where amount<0),0)::text as negative,
      coalesce(sum(amount::numeric),0)::text as net
    from classified group by account,kind
  )
  select to_char(b.stop-interval '1 month','YYYY-MM-DD') as "from",to_char(b.stop,'YYYY-MM-DD') as "to",
    coalesce((select jsonb_agg(to_jsonb(g)) from grouped g),'[]'::jsonb) as rows from bounds b`,[
    staffLedgerAccounts.filter(x=>x!=='other'),staffLedgerKinds.filter(x=>x!=='other')]);
  if(!input)return invalid();
  return projectStaffLedger(input);
}
