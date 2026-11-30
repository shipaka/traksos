import {createHash} from 'node:crypto';
import type {ExpenseFact,ExpenseScope} from './externalCostEvidence.ts';

export type ManifestPosting=Pick<ExpenseFact,'operationKey'|'sourceRef'|'state'|'category'|'kind'|'amountMinor'>;
export interface ManifestScope extends ExpenseScope {day:string}
export interface ExpenseManifest {
  count:number;
  chargesMinor:number;
  creditsMinor:number;
  digest:string;
}
const max=BigInt(Number.MAX_SAFE_INTEGER);
const natural=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const key=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=128&&x.trim()===x;
function day(x:unknown):x is string{
  if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x))return false;
  const ms=Date.parse(x+'T00:00:00Z');
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===x;
}
export function validExpenseManifest(m:unknown):m is ExpenseManifest{
  if(!m||typeof m!=='object')return false;
  const v=m as Partial<ExpenseManifest>;
  return natural(v.count)&&v.count<=100000&&natural(v.chargesMinor)&&natural(v.creditsMinor)&&
    typeof v.digest==='string'&&/^[a-f0-9]{64}$/.test(v.digest);
}
/** Versioned, deterministic manifest over reconciled canonical postings.
 * Hash is an integrity comparison, NOT a signature or proof of authenticity.
 * The trusted upstream must independently produce the expected manifest.
 */
export function buildExpenseManifest(scope:ManifestScope,rows:readonly ManifestPosting[]):ExpenseManifest|null{
  if(!scope||!key(scope.accountingKey)||!key(scope.serviceKey)||
     typeof scope.currency!=='string'||!/^[A-Z]{3}$/.test(scope.currency)||!day(scope.day)||
     !Array.isArray(rows)||rows.length>100000)return null;
  const seen=new Set<string>();
  const entries: [string,string,string,string,number][]=[];
  let charges=0n,credits=0n;
  for(const p of rows as readonly ManifestPosting[]){
    if(!p||!key(p.operationKey)||!key(p.sourceRef)||!natural(p.amountMinor)||
       !['reconciled','pending','estimate'].includes(p.state)||
       !['fixed','variable','unclassified'].includes(p.category)||!['charge','credit'].includes(p.kind)||
       seen.has(p.operationKey))return null;
    seen.add(p.operationKey);
    if(p.state==='pending')return null;
    if(p.state==='estimate')continue;
    entries.push([p.operationKey,p.sourceRef,p.category,p.kind,p.amountMinor]);
    if(p.kind==='charge')charges+=BigInt(p.amountMinor);else credits+=BigInt(p.amountMinor);
  }
  if(charges>max||credits>max)return null;
  entries.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
  const digest=createHash('sha256').update(JSON.stringify([
    'external-expense-manifest-v1',scope.accountingKey,scope.serviceKey,scope.currency,scope.day,entries,
  ])).digest('hex');
  return {count:entries.length,chargesMinor:Number(charges),creditsMinor:Number(credits),digest};
}
export function expenseManifestMatches(expected:unknown,actual:ExpenseManifest|null):boolean{
  return validExpenseManifest(expected)&&actual!==null&&expected.count===actual.count&&
    expected.chargesMinor===actual.chargesMinor&&expected.creditsMinor===actual.creditsMinor&&expected.digest===actual.digest;
}
