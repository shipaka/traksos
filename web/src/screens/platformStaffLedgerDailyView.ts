export const dailyLedgerWindows=['7d','30d','month'] as const;
export type DailyLedgerWindow=typeof dailyLedgerWindows[number];
type Amounts={entries:string;positive:string;negative:string;net:string;platformNet:string};
export type DailyLedgerRow=Amounts&{day:string};
export type DailyLedgerReport={role:'accountant';window:DailyLedgerWindow;timezone:'Europe/Moscow';source:'ledger_entries';coverage:'external_unverified';unit:'kopecks';period:{from:string;to:string};totals:Amounts&{daysWithEntries:number};rows:DailyLedgerRow[]};
const invalid=():never=>{throw Error('Дневная детализация не прошла проверку. Обновите отчёт.');};
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:invalid();
const exact=(v:Record<string,unknown>,keys:string[])=>{if(Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))invalid();};
const unsigned=(v:unknown):string=>typeof v==='string'&&/^(0|[1-9]\d{0,29})$/.test(v)?v:invalid();
const signed=(v:unknown):string=>typeof v==='string'&&/^(0|-?[1-9]\d{0,29})$/.test(v)?v:invalid();
const fields=['entries','positive','negative','net','platformNet'];
function amounts(v:Record<string,unknown>):Amounts{
  const a={entries:unsigned(v.entries),positive:unsigned(v.positive),negative:unsigned(v.negative),net:signed(v.net),platformNet:signed(v.platformNet)};
  const n=BigInt(a.entries),p=BigInt(a.positive),m=BigInt(a.negative),f=BigInt(a.platformNet);
  if(p-m!==BigInt(a.net)||f>p||f< -m||(n===0n&&(p!==0n||m!==0n)))return invalid();
  return a;
}
function date(v:unknown){
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return invalid();
  const t=new Date(v+'T00:00:00.000Z');
  if(!Number.isFinite(t.getTime())||t.toISOString().slice(0,10)!==v)return invalid();
  return t.getTime();
}
export function decodeStaffLedgerDaily(input:unknown,expected:DailyLedgerWindow):DailyLedgerReport{
  const v=obj(input);exact(v,['role','window','timezone','source','coverage','unit','period','totals','rows']);
  if(v.role!=='accountant'||v.window!==expected||!dailyLedgerWindows.includes(expected)||v.timezone!=='Europe/Moscow'||
    v.source!=='ledger_entries'||v.coverage!=='external_unverified'||v.unit!=='kopecks')return invalid();
  const period=obj(v.period);exact(period,['from','to']);
  const from=date(period.from),to=date(period.to),length=(to-from)/86400000;
  if(expected==='7d'?length!==7:expected==='30d'?length!==30:
    (length<28||length>31||!(period.from as string).endsWith('-01')||!(period.to as string).endsWith('-01')))return invalid();
  if(!Array.isArray(v.rows)||v.rows.length!==length)return invalid();
  const t=obj(v.totals);exact(t,[...fields,'daysWithEntries']);
  const totals=amounts(t);
  const sum:Record<keyof Amounts,bigint>={entries:0n,positive:0n,negative:0n,net:0n,platformNet:0n};
  let daysWithEntries=0;
  const rows:DailyLedgerRow[]=v.rows.map((raw,i)=>{
    const row=obj(raw);exact(row,['day',...fields]);
    const day=new Date(from+i*86400000).toISOString().slice(0,10);
    if(row.day!==day)return invalid();
    const a=amounts(row);
    for(const k of Object.keys(sum) as (keyof Amounts)[])sum[k]+=BigInt(a[k]);
    if(a.entries!=='0')daysWithEntries++;
    return {day,...a};
  });
  if(t.daysWithEntries!==daysWithEntries||(Object.keys(sum) as (keyof Amounts)[]).some(k=>sum[k]!==BigInt(totals[k])))return invalid();
  return {role:'accountant',window:expected,timezone:'Europe/Moscow',source:'ledger_entries',coverage:'external_unverified',unit:'kopecks',
    period:{from:period.from as string,to:period.to as string},totals:{...totals,daysWithEntries},rows};
}
