import type { ExpenseScope } from './externalCostEvidence.ts';

/** P10-18 candidate contract: operational metadata only. Expense amounts remain in #376.
 * The server-owned inventory and evidence must be verified by a trusted adapter.
 * This module never performs a provider request, switches a service or authorizes expenditure.
 */
export type Criticality='critical'|'important'|'optional';
export type Capability='hosting'|'database'|'sms'|'telephony'|'payment'|'invoice'|'insurance'|'parts'|'push'|'ai'|'maps';
export interface ProviderDependency {
  providerKey:string;
  criticality:Criticality;
  capabilities:readonly Capability[];
  expenseScopes:readonly ExpenseScope[];
  evidenceRef:string;
  verifiedAt:string;
  contract:{reference:string;expiresDay:string|null}|null;
  recovery:{planRef:string;lastExerciseAt:string|null;exerciseResult:'passed'|'failed'|'unknown'}|null;
  alternatives:readonly {providerKey:string;status:'candidate'|'approved';evidenceRef:string|null}[];
}
export interface DependencyPolicy {
  expectedProviderKeys:readonly string[];
  metadataMaxAgeDays:number;
  exerciseMaxAgeDays:number;
  contractNoticeDays:number;
}
const capabilities:readonly Capability[]=['hosting','database','sms','telephony','payment','invoice','insurance','parts','push','ai','maps'];
const identifier=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(v);
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const instant=(v:unknown):number|null=>{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(v))return null;
  const t=Date.parse(v);
  return Number.isFinite(t)&&new Date(t).toISOString().replace('.000Z','Z')===v.replace('.000Z','Z')?t:null;
};
const day=(v:unknown):number|null=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)?instant(v+'T00:00:00Z'):null;
const unique=(v:readonly string[])=>new Set(v).size===v.length;
const DAY=86400000;
function scopeValid(s:ExpenseScope){
  return !!s&&identifier(s.accountingKey)&&identifier(s.serviceKey)&&typeof s.currency==='string'&&/^[A-Z]{3}$/.test(s.currency);
}
function rowValid(r:ProviderDependency,now:number){
  if(!r||!identifier(r.providerKey)||!['critical','important','optional'].includes(r.criticality)||
    !Array.isArray(r.capabilities)||r.capabilities.length===0||!unique(r.capabilities)||
    !r.capabilities.every(c=>capabilities.includes(c))||!identifier(r.evidenceRef))return false;
  const verified=instant(r.verifiedAt);
  if(verified===null||verified>now)return false;
  if(!Array.isArray(r.expenseScopes)||r.expenseScopes.length>100||!r.expenseScopes.every(scopeValid)||
    !unique(r.expenseScopes.map(s=>JSON.stringify([s.accountingKey,s.serviceKey,s.currency]))))return false;
  if(r.contract!==null&&(!r.contract||!identifier(r.contract.reference)||
    (r.contract.expiresDay!==null&&day(r.contract.expiresDay)===null)))return false;
  if(r.recovery!==null){
    if(!r.recovery||!identifier(r.recovery.planRef)||!['passed','failed','unknown'].includes(r.recovery.exerciseResult))return false;
    const exercised=instant(r.recovery.lastExerciseAt);
    if(r.recovery.lastExerciseAt!==null&&(exercised===null||exercised>verified))return false;
    if(r.recovery.exerciseResult!=='unknown'&&exercised===null)return false;
  }
  if(!Array.isArray(r.alternatives)||r.alternatives.length>100||
    !r.alternatives.every(a=>a&&identifier(a.providerKey)&&a.providerKey!==r.providerKey&&
      ['candidate','approved'].includes(a.status)&&(a.evidenceRef===null||identifier(a.evidenceRef))&&
      (a.status!=='approved'||a.evidenceRef!==null))||
    !unique(r.alternatives.map(a=>a.providerKey)))return false;
  return true;
}
export function projectProviderDependencies(policy:DependencyPolicy,records:readonly ProviderDependency[],at:Date){
  const now=at.getTime();
  const unavailable={status:'unavailable' as const,reason:'invalid_or_conflicting_inventory' as const};
  if(!Number.isFinite(now)||!policy||!Array.isArray(policy.expectedProviderKeys)||
    policy.expectedProviderKeys.length===0||policy.expectedProviderKeys.length>500||
    !policy.expectedProviderKeys.every(identifier)||!unique(policy.expectedProviderKeys)||
    !integer(policy.metadataMaxAgeDays,1,366)||!integer(policy.exerciseMaxAgeDays,1,366)||
    !integer(policy.contractNoticeDays,0,366)||!Array.isArray(records)||records.length>500)return unavailable;
  const expected=new Set(policy.expectedProviderKeys), byKey=new Map<string,ProviderDependency>();
  for(const record of records){
    if(!rowValid(record,now)||!expected.has(record.providerKey)||byKey.has(record.providerKey))return unavailable;
    byKey.set(record.providerKey,record);
  }
  const today=Math.floor(now/DAY)*DAY;
  // A shared expense scope is deliberately not attributed exclusively to any provider.
  const scopeOwners=new Map<string,number>();
  for(const r of byKey.values())for(const s of r.expenseScopes){
    const k=JSON.stringify([s.accountingKey,s.serviceKey,s.currency]);
    scopeOwners.set(k,(scopeOwners.get(k)??0)+1);
  }
  const rows=policy.expectedProviderKeys.map(providerKey=>{
    const r=byKey.get(providerKey);
    if(!r)return {providerKey,status:'missing' as const};
    const stale=now-instant(r.verifiedAt)!>policy.metadataMaxAgeDays*DAY;
    const expiry=r.contract?.expiresDay?day(r.contract.expiresDay):null;
    const contractStatus=stale||expiry===null?'unknown':expiry<today?'expired':expiry-today<=policy.contractNoticeDays*DAY?'review_due':'dated';
    const exercise=instant(r.recovery?.lastExerciseAt);
    const recoveryStatus=stale||!r.recovery||exercise===null?'unverified':
      r.recovery.exerciseResult==='failed'?'failed':
      r.recovery.exerciseResult!=='passed'?'unverified':
      now-exercise>policy.exerciseMaxAgeDays*DAY?'stale_exercise':'recorded_exercise_passed';
    return {providerKey,status:stale?'stale' as const:'recorded' as const,
      criticality:r.criticality,capabilities:[...r.capabilities],verifiedAt:r.verifiedAt,
      contractStatus,recoveryStatus,hasRecoveryPlan:!!r.recovery,
      expenseLinks:r.expenseScopes.map(s=>({accountingKey:s.accountingKey,serviceKey:s.serviceKey,currency:s.currency,
        shared:(scopeOwners.get(JSON.stringify([s.accountingKey,s.serviceKey,s.currency]))??0)>1})),
      alternatives:r.alternatives.map(a=>({providerKey:a.providerKey,
        status:!stale&&a.status==='approved'?'recorded_approval':'unverified_candidate'})),
      // Neither a plan nor an exercise proves present availability or authority to switch.
      availability:'unknown' as const,automaticSwitchAllowed:false as const};
  });
  return {status:'report' as const,asOf:at.toISOString(),rows,
    coverage:rows.some(r=>r.status!=='recorded')?'partial':'expected_inventory_recorded',
    scope:'operational_metadata_only' as const};
}
