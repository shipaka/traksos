type Coverage='complete'|'partial'|'unavailable';
type Row={
  bucket:string;acquiredCustomers:number;payingCustomers:number|null;
  netCommissionKopecks:string|null;variableCostKopecks:string|null;
  acquisitionCoverage:'complete';financeCoverage:Coverage;costCoverage:Coverage;
  observedNetCommissionPerAcquiredCustomerKopecks:string|null;
  observedContributionKopecks:string|null;
  observedContributionPerAcquiredCustomerKopecks:string|null;
};
export type LtvView={releaseId:string;approvedAt:string;expiresAt:string;report:{
  scope:{cohortFrom:string;cohortToExclusive:string;observedToExclusive:string;policyId:string;currency:'RUB'};
  timezone:'UTC';kind:'observed_not_forecast';coverage:'eligible'|'restricted';rows:Row[];
}};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,expected:string[])=>Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const date=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&
  Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const instant=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&
  Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const coverage=(v:unknown):v is Coverage=>v==='complete'||v==='partial'||v==='unavailable';
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const money=(v:unknown):v is string|null=>v===null||(typeof v==='string'&&/^(?:0|-?[1-9][0-9]{0,18})$/.test(v));
const average=(v:unknown):v is string|null=>v===null||(typeof v==='string'&&/^-?(?:0|[1-9][0-9]{0,18})\.[0-9]{4}$/.test(v));
const fail=():never=>{throw Error('Некорректный отчёт аналитики');};
export function ltvEnabled(v:unknown){return obj(v)&&keys(v,['enabled'])&&v.enabled===true;}

export function decodeApprovedLtv(v:unknown,now=Date.now()):LtvView{
  if(!obj(v)||!keys(v,['releaseId','approvedAt','expiresAt','report'])||!uuid(v.releaseId)||
    !instant(v.approvedAt)||!instant(v.expiresAt)||!Number.isFinite(now)||
    Date.parse(v.approvedAt)>now||Date.parse(v.expiresAt)<=now)return fail();
  const r=v.report;
  if(!obj(r)||!keys(r,['scope','timezone','kind','coverage','rows'])||r.timezone!=='UTC'||
    r.kind!=='observed_not_forecast'||(r.coverage!=='eligible'&&r.coverage!=='restricted')||
    !Array.isArray(r.rows)||r.rows.length>10002)return fail();
  const s=r.scope;
  if(!obj(s)||!keys(s,['cohortFrom','cohortToExclusive','observedToExclusive','policyId','currency'])||
    !date(s.cohortFrom)||!date(s.cohortToExclusive)||!date(s.observedToExclusive)||
    s.cohortFrom>=s.cohortToExclusive||s.cohortToExclusive>s.observedToExclusive||
    Date.parse(s.observedToExclusive+'T00:00:00Z')>Date.parse(v.approvedAt)||
    typeof s.policyId!=='string'||!/^[a-z0-9][a-z0-9_-]{0,47}$/.test(s.policyId)||s.currency!=='RUB')return fail();
  const rows:Row[]=[],seen=new Set<string>();
  for(const x of r.rows){
    if(!obj(x)||!keys(x,['bucket','acquiredCustomers','payingCustomers','netCommissionKopecks',
      'variableCostKopecks','acquisitionCoverage','financeCoverage','costCoverage',
      'observedNetCommissionPerAcquiredCustomerKopecks','observedContributionKopecks',
      'observedContributionPerAcquiredCustomerKopecks'])||
      !(x.bucket==='direct'||x.bucket==='unknown'||(uuid(x.bucket)&&x.bucket===x.bucket.toLowerCase()))||
      seen.has(x.bucket)||!count(x.acquiredCustomers)||x.acquiredCustomers<2||
      (x.payingCustomers!==null&&(!count(x.payingCustomers)||x.payingCustomers<2||x.acquiredCustomers-x.payingCustomers<2))||
      x.acquisitionCoverage!=='complete'||!coverage(x.financeCoverage)||!coverage(x.costCoverage)||
      !money(x.netCommissionKopecks)||!money(x.variableCostKopecks)||!money(x.observedContributionKopecks)||
      !average(x.observedNetCommissionPerAcquiredCustomerKopecks)||!average(x.observedContributionPerAcquiredCustomerKopecks)||
      (x.variableCostKopecks!==null&&x.variableCostKopecks.startsWith('-'))||
      (x.financeCoverage==='complete')!==(x.netCommissionKopecks!==null)||
      (x.financeCoverage==='complete')!==(x.payingCustomers!==null)||
      (x.costCoverage==='complete')!==(x.variableCostKopecks!==null)||
      (x.netCommissionKopecks!==null)!==(x.observedNetCommissionPerAcquiredCustomerKopecks!==null)||
      (x.netCommissionKopecks!==null&&x.variableCostKopecks!==null)!==(x.observedContributionKopecks!==null)||
      (x.observedContributionKopecks!==null)!==(x.observedContributionPerAcquiredCustomerKopecks!==null))return fail();
    seen.add(x.bucket);
    rows.push({bucket:x.bucket,acquiredCustomers:x.acquiredCustomers,payingCustomers:x.payingCustomers,
      netCommissionKopecks:x.netCommissionKopecks,variableCostKopecks:x.variableCostKopecks,
      acquisitionCoverage:x.acquisitionCoverage,financeCoverage:x.financeCoverage,costCoverage:x.costCoverage,
      observedNetCommissionPerAcquiredCustomerKopecks:x.observedNetCommissionPerAcquiredCustomerKopecks,
      observedContributionKopecks:x.observedContributionKopecks,
      observedContributionPerAcquiredCustomerKopecks:x.observedContributionPerAcquiredCustomerKopecks});
  }
  return {releaseId:v.releaseId,approvedAt:v.approvedAt,expiresAt:v.expiresAt,
    report:{scope:{cohortFrom:s.cohortFrom,cohortToExclusive:s.cohortToExclusive,
      observedToExclusive:s.observedToExclusive,policyId:s.policyId,currency:'RUB'},
      timezone:'UTC',kind:'observed_not_forecast',coverage:r.coverage,rows}};
}

/** Convert the validated decimal kopeck string without floating point or
 * rounding. Averages may need up to six decimal places in RUB. */
export function ltvRub(value:string|null):string{
  if(value===null)return 'Нет данных';
  const negative=value.startsWith('-'),[whole,fraction='']=value.replace(/^-/,'').split('.');
  const digits=whole.padStart(3,'0');
  const rubles=digits.slice(0,-2).replace(/\B(?=(\d{3})+(?!\d))/g,' ');
  const decimal=(digits.slice(-2)+fraction).replace(/0+$/,'').padEnd(2,'0');
  return (negative?'\u2212':'')+rubles+','+decimal+' ₽';
}
export const ltvBucketLabel=(bucket:string)=>bucket==='direct'?'Прямой источник':
  bucket==='unknown'?'Источник не установлен':'Кампания '+bucket;
