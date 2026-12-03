export const ledgerAccounts=['client','platform','performer','payout','provider_fee','other'] as const;
export const ledgerKinds=['payment','earning','fee','commission','payout','refund','cash_commission','cash_commission_paid','adjustment','other'] as const;
export type LedgerAccount=typeof ledgerAccounts[number];
export type LedgerKind=typeof ledgerKinds[number];
type Amounts={entries:string;positive:string;negative:string;net:string};
export type LedgerRow=Amounts&{account:LedgerAccount;kind:LedgerKind};
export type LedgerReport={role:'accountant';period:{from:string;to:string};source:'ledger_entries';unit:'kopecks';totals:Amounts&{otherEntries:string};rows:LedgerRow[]};
const invalid=():never=>{throw Error('Детализация проводок не прошла проверку. Обновите отчёт.');};
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:invalid();
const exact=(v:Record<string,unknown>,keys:string[])=>{if(Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))invalid();};
const unsigned=(v:unknown):string=>typeof v==='string'&&/^(0|[1-9]\d{0,29})$/.test(v)?v:invalid();
const signed=(v:unknown):string=>typeof v==='string'&&/^(0|-?[1-9]\d{0,29})$/.test(v)?v:invalid();
const fields=['entries','positive','negative','net'];
function amounts(v:Record<string,unknown>):Amounts{
  const a={entries:unsigned(v.entries),positive:unsigned(v.positive),negative:unsigned(v.negative),net:signed(v.net)};
  if(BigInt(a.positive)-BigInt(a.negative)!==BigInt(a.net))return invalid();
  return a;
}
export function decodeStaffLedger(input:unknown):LedgerReport{
  const v=obj(input);exact(v,['role','period','source','unit','totals','rows']);
  if(v.role!=='accountant'||v.source!=='ledger_entries'||v.unit!=='kopecks'||!Array.isArray(v.rows)||v.rows.length>60)return invalid();
  const period=obj(v.period);exact(period,['from','to']);
  const from=period.from,to=period.to;
  if(typeof from!=='string'||typeof to!=='string'||!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(from)||!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(to))return invalid();
  const y=Number(from.slice(0,4)),m=Number(from.slice(5,7));
  if(to!==String(y+(m===12?1:0)).padStart(4,'0')+'-'+String(m===12?1:m+1).padStart(2,'0')+'-01')return invalid();
  const t=obj(v.totals);exact(t,[...fields,'otherEntries']);
  const totals={...amounts(t),otherEntries:unsigned(t.otherEntries)};
  const seen=new Set<string>();
  let n=0n,p=0n,d=0n,s=0n,other=0n;
  const rows:LedgerRow[]=v.rows.map(raw=>{
    const row=obj(raw);exact(row,['account','kind',...fields]);
    const account=ledgerAccounts.find(a=>a===row.account),kind=ledgerKinds.find(k=>k===row.kind);
    if(!account||!kind||seen.has(account+':'+kind))return invalid();
    seen.add(account+':'+kind);
    const a=amounts(row);if(a.entries==='0')return invalid();
    n+=BigInt(a.entries);p+=BigInt(a.positive);d+=BigInt(a.negative);s+=BigInt(a.net);
    if(account==='other'||kind==='other')other+=BigInt(a.entries);
    return {account,kind,...a};
  });
  if(n!==BigInt(totals.entries)||p!==BigInt(totals.positive)||d!==BigInt(totals.negative)||s!==BigInt(totals.net)||other!==BigInt(totals.otherEntries))return invalid();
  rows.sort((a,b)=>ledgerAccounts.indexOf(a.account)-ledgerAccounts.indexOf(b.account)||ledgerKinds.indexOf(a.kind)-ledgerKinds.indexOf(b.kind));
  return {role:'accountant',period:{from,to},source:'ledger_entries',unit:'kopecks',totals,rows};
}
export function ledgerRub(v:string){
  const n=BigInt(v),a=n<0n?-n:n;
  return (n<0n?'−':'')+(a/100n).toLocaleString('ru-RU')+','+(a%100n).toString().padStart(2,'0')+' ₽';
}
