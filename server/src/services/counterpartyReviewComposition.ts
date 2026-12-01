import type { Db } from '../db/index.ts';
import { counterpartyFields, type CounterpartyField } from '../domain/counterpartyEvidence.ts';
import { createCounterpartyCurrentAuthority, counterpartyKeyFingerprint, type CounterpartyCurrentAuthorityConfig } from './counterpartyCurrentAuthority.ts';
import { createSignedCounterpartySource, type SignedCounterpartyConfig } from './counterpartySignedEvidence.ts';
import { createCounterpartySourceCollection, COUNTERPARTY_MAX_SOURCES, type CounterpartyLocalSource } from './counterpartySourceCollection.ts';
import { createPgCounterpartyRevisionFence } from './counterpartyEvidenceRevision.ts';
import { readPgCounterpartyInvoiceGrant } from './counterpartyInvoiceGrantStore.ts';
import type { TochkaCounterpartyReviewDeps } from './tochkaCounterpartyReview.ts';

export interface ScopedCounterpartyBinding extends Omit<SignedCounterpartyConfig,'now'|'revisionFence'|'currentAuthority'> {
  authority: Omit<CounterpartyCurrentAuthorityConfig,'now'>;
}
export interface CounterpartyReviewCompositionConfig {
  enabled: true;
  now: () => Date;
  policy: TochkaCounterpartyReviewDeps['policy'];
  bindings: readonly ScopedCounterpartyBinding[];
  readTimeoutMs: number;
  maxConcurrentReads: number;
}
const MAX_BINDINGS = 256; // proposed bounded pilot registry
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const validId = (v:unknown): v is string => typeof v==='string' && v.length>0 && v.length<=160 &&
  v.trim()===v && !/[\x00-\x1f\x7f]/.test(v);
function validFields(fields:readonly CounterpartyField[]):boolean {
  return Array.isArray(fields)&&fields.length>0&&fields.every(f=>counterpartyFields.includes(f))&&
    new Set(fields).size===fields.length;
}
const unavailable=()=>({coverage:'unavailable' as const,observations:[]});

/** One composition per server instance, not per request. No grant issuance.
 * Exact payer-scope binding only; never infer legal identity or use a default key.
 * Disabled by default; only the caller may explicitly mount the resulting route.
 */
export function createCounterpartyReviewComposition(db:Db,
  config?:CounterpartyReviewCompositionConfig|{enabled:false}):TochkaCounterpartyReviewDeps|undefined {
  if(config?.enabled!==true)return undefined;
  if(db.driver!=='pg')throw Error('Counterparty review requires PostgreSQL');
  const {now,readTimeoutMs,maxConcurrentReads}=config;
  if(typeof now!=='function'||!Number.isInteger(readTimeoutMs)||readTimeoutMs<1||readTimeoutMs>10000||
      !Number.isInteger(maxConcurrentReads)||maxConcurrentReads<1||maxConcurrentReads>32||
      !Array.isArray(config.bindings)||config.bindings.length<1||config.bindings.length>MAX_BINDINGS||
      !validFields(config.policy.requiredFields)||!config.policy.requiredFields.includes('inn')||
      !Array.isArray(config.policy.sources)||config.policy.sources.length<1||config.policy.sources.length>COUNTERPARTY_MAX_SOURCES)
    throw Error('Invalid counterparty review composition');
  const policy=Object.freeze({
    requiredFields:Object.freeze([...config.policy.requiredFields]),
    sources:Object.freeze(config.policy.sources.map(r=>{
      if(!validId(r.sourceId)||!validFields(r.fields)||!Number.isSafeInteger(r.maxAgeMs)||r.maxAgeMs<1)
        throw Error('Invalid counterparty source policy');
      return Object.freeze({...r,fields:Object.freeze([...r.fields])});
    })),
  });
  const rules=new Map(policy.sources.map(r=>[r.sourceId,r]));
  if(rules.size!==policy.sources.length||policy.requiredFields.some(f=>!policy.sources.some(r=>r.fields.includes(f))))
    throw Error('Duplicate source or missing field authority');
  const exporterKeys=new Set<string>(),authorityKeys=new Set<string>();
  const bySource=new Map<string,Map<string,CounterpartyLocalSource>>();
  const revisionFence=createPgCounterpartyRevisionFence(db);
  for(const binding of config.bindings){
    if(!rules.has(binding.sourceId)||!uuid.test(binding.scopeId)||!binding.authority)
      throw Error('Unconfigured counterparty source or scope');
    const fp=counterpartyKeyFingerprint(binding.publicKey);
    const afp=counterpartyKeyFingerprint(binding.authority.publicKey);
    exporterKeys.add(fp);authorityKeys.add(afp);
    let scopes=bySource.get(binding.sourceId);
    if(!scopes){scopes=new Map();bySource.set(binding.sourceId,scopes);}
    if(scopes.has(binding.scopeId))throw Error('Duplicate counterparty scope/source binding');
    const currentAuthority=createCounterpartyCurrentAuthority({...binding.authority,now});
    const reader=createSignedCounterpartySource({...binding,now,revisionFence,currentAuthority});
    scopes.set(binding.scopeId,reader);
  }
  if([...exporterKeys].some(k=>authorityKeys.has(k)))throw Error('Evidence and authority keys must be separate');
  const readers:CounterpartyLocalSource[]=[...bySource].map(([sourceId,scopes])=>({
    sourceId,
    async read(lookup,signal){
      const reader=scopes.get(lookup.scopeId);
      if(!reader||signal.aborted)return {...unavailable(),lookup:{...lookup}};
      return reader.read(lookup,signal);
    },
  }));
  // A single collector bounds all scopes together; never allocate one limiter per scope.
  const collect=createCounterpartySourceCollection(policy,readers,maxConcurrentReads);
  return Object.freeze({now,policy,readTimeoutMs,readGrant:readPgCounterpartyInvoiceGrant,readEvidence:collect});
}
