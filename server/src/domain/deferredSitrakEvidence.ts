import { createHash } from 'node:crypto';
import { z } from 'zod';
import { auditDeferredSitrak } from './deferredSitrakAudit.ts';

const clean=(max:number)=>z.string().trim().min(1).max(max).refine(v=>!/[\u0000-\u001f\u007f]/.test(v),'control characters');
const exact=clean(120).refine(v=>! /^(unknown|unspecified|any|all|n\/a|нет|неизвестно|любой|\*|-)$/i.test(v),'exact identity required').refine(v=>!v.includes('*'),'wildcard not allowed');
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const https=clean(2000).refine(v=>{try {const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password;} catch {return false;}},'HTTPS URL required');
const artifact=z.object({sha256:digest,locator:clean(500)}).strict();
const document=z.object({
  issuer:exact, documentId:exact, edition:exact, url:https, artifact,
  access:z.enum(['authorized','restricted','unconfirmed']),
  rights:z.enum(['confirmed_for_proposed_use','restricted','unconfirmed']),
  rightsReference:clean(500).optional()
}).strict();
const scope=z.object({make:z.literal('SITRAK'),vehicleModel:exact,ecuManufacturer:exact,ecuFamily:exact,partNumber:exact,softwareVersion:exact}).strict();
const protocol=z.enum(['J1939','UDS','OEM','J1587','KWP2000','ISO11992','BLINK']);
const identifier=z.object({protocol,code:clean(120),radix:z.enum(['decimal','hex','mixed','opaque']),formatReference:clean(500)}).strict();
const observation=z.object({
  scope, artifact, identifier:identifier.omit({formatReference:true}),
  provenance:z.enum(['authorized_vehicle_capture','authorized_bench_capture','unconfirmed'])
}).strict();
const dossier=z.object({
  sourceRow:z.number().int().positive(), scope, document, proposed:identifier,
  proposedTitleRu:clean(250), observation:observation.optional(),
  mappingExplanation:clean(2000),
  conflictResolution:z.object({documentReference:clean(500),explanation:clean(2000)}).strict().optional()
}).strict();
const pack=z.object({schema:z.literal('traksos.dtc.deferred-evidence.v1'),registryBlobSha:z.string().regex(/^[a-f0-9]{40}$/),dossiers:z.array(dossier).max(2000)}).strict();
const queue=z.object({rows:z.array(z.object({sourceRow:z.number(),sourceSystem:z.string(),reason:z.string(),priorJournalFinding:z.string().optional()}))});
type Dossier=z.infer<typeof dossier>;
type Scope=z.infer<typeof scope>;
const scopeKey=(s:Scope)=>JSON.stringify([s.make,s.vehicleModel,s.ecuManufacturer,s.ecuFamily,s.partNumber,s.softwareVersion].map(v=>v.toUpperCase()));
function canonicalCode(p:Dossier['proposed']):string|null {
  if(p.protocol==='J1939'){
    const m=/^(\d{1,6}):(\d{1,2})$/.exec(p.code);
    if(p.radix!=='decimal'||!m||Number(m[1])>524287||Number(m[2])>31)return null;
    return Number(m[1])+':'+Number(m[2]);
  }
  if(p.protocol==='UDS')return p.radix==='hex'&&/^[0-9a-f]{6}$/i.test(p.code)?p.code.toUpperCase():null;
  // Do not guess identifier grammar or normalize manufacturer-specific formats.
  return null;
}
export function inspectDeferredSitrakEvidence(sourceBytes:Buffer,registryBytes:Buffer,input:unknown){
  const registry=JSON.parse(registryBytes.toString('utf8'));
  const base=auditDeferredSitrak(sourceBytes,registry);
  if(!base.ok)throw Error('Deferred registry audit failed: '+base.errors.join('; '));
  const evidence=pack.parse(input);
  const registryBlob=createHash('sha1').update('blob '+registryBytes.length+'\0').update(registryBytes).digest('hex');
  if(registryBlob!==evidence.registryBlobSha)throw Error('Evidence registry blob mismatch');
  const rows=queue.parse(registry).rows;
  const byRow=new Map(rows.map(r=>[r.sourceRow,r]));
  const keys=new Map<string,number[]>();
  const entries=evidence.dossiers.map((d,index)=>{
    const row=byRow.get(d.sourceRow);
    if(!row)throw Error('Unknown deferred source row '+d.sourceRow);
    const blockers:string[]=[];
    const code=canonicalCode(d.proposed);
    if(!code)blockers.push('identifier_format_requires_manual_review');
    if(row.reason==='missing_identifier_placeholder')blockers.push('placeholder_not_a_dtc');
    if(row.reason==='possible_cause_link_not_independent_dtc')blockers.push('linked_cause_not_independent_dtc');
    if(d.document.access!=='authorized')blockers.push('document_access_unconfirmed');
    if(d.document.rights!=='confirmed_for_proposed_use'||!d.document.rightsReference)blockers.push('reuse_rights_unconfirmed');
    if(!d.observation)blockers.push('missing_vehicle_or_bench_observation');
    else {
      const o=d.observation;
      if(o.provenance==='unconfirmed')blockers.push('observation_provenance_unconfirmed');
      if(scopeKey(o.scope)!==scopeKey(d.scope))blockers.push('observation_scope_mismatch');
      if(o.identifier.protocol!==d.proposed.protocol||o.identifier.radix!==d.proposed.radix||
         canonicalCode({...o.identifier,formatReference:d.proposed.formatReference})!==code||code===null)
        blockers.push('observed_identifier_mismatch');
    }
    if(row.priorJournalFinding==='spn_conflict_reported'&&!d.conflictResolution)blockers.push('prior_spn_conflict_unresolved');
    if(code!==null){
      const key=JSON.stringify([scopeKey(d.scope),d.proposed.protocol,code]);
      const list=keys.get(key)??[];list.push(index);keys.set(key,list);
    }
    return {sourceRow:d.sourceRow,scope:d.scope,proposed:d.proposed,blockers};
  });
  for(const indices of keys.values())if(indices.length>1)for(const i of indices)entries[i].blockers.push('duplicate_or_conflicting_proposal');
  // Different proposals for one source row require explicit operator reconciliation, even across scopes.
  const rowCounts=new Map<number,number>();
  for(const e of entries)rowCounts.set(e.sourceRow,(rowCounts.get(e.sourceRow)??0)+1);
  for(const e of entries)if((rowCounts.get(e.sourceRow)??0)>1)e.blockers.push('multiple_proposals_for_source_row');
  const covered=new Set(entries.map(e=>e.sourceRow));
  return {
    totalDeferredRows:rows.length, dossierCount:entries.length, coveredRows:covered.size,
    missingEvidenceRows:rows.filter(r=>!covered.has(r.sourceRow)).map(r=>r.sourceRow),
    structurallyCompleteForManualReview:entries.filter(e=>e.blockers.length===0).length,
    publishable:0, entries:entries.map(e=>({...e,status:e.blockers.length?'hold':'manual_review_required'}))
  };
}
