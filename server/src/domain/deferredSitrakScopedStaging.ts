import { createHash, createPublicKey, verify } from 'node:crypto';
import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { prepareDeferredHandoff, type HandoffPolicy } from './deferredSitrakHandoff.ts';
import type { ModerationInputs } from './deferredSitrakModeration.ts';
import { inspectIntake } from './sharedDtcIntake.ts';

export const DEFERRED_STAGING_ORIGIN='SITRAK_DEFERRED_SCOPED_V1';
const sha=(b:string|Buffer)=>createHash('sha256').update(b).digest('hex');
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const instant=z.string().datetime({offset:true});
const bodySchema=z.object({
  schema:z.literal('traksos.dtc.scoped-staging-authorization.v1'),
  action:z.literal('insert_scoped_pending_candidate'),
  packetSha256:digest,handoffAuthorizationSha256:digest,candidateId:digest,
  database:z.string(),role:z.string(),issuedAt:instant,expiresAt:instant
}).strict();
const authSchema=bodySchema.extend({signature:z.string().regex(/^[A-Za-z0-9+/]{86}==$/)});
type AuthBody=z.infer<typeof bodySchema>;
export function scopedStagingAuthorizationBytes(a:AuthBody){
  const v=bodySchema.parse(a);
  return Buffer.from(JSON.stringify([v.schema,v.action,v.packetSha256,v.handoffAuthorizationSha256,v.candidateId,v.database,v.role,v.issuedAt,v.expiresAt]));
}
const dossierFields=z.object({dossiers:z.array(z.object({
  sourceRow:z.number().int().positive(),proposedTitleRu:z.string(),
  document:z.object({url:z.string(),artifact:z.object({locator:z.string()})})
}))});
export interface ScopedStagingPolicy extends HandoffPolicy { stagingPublicKeyPem:string }

function derive(input:ModerationInputs,response:Buffer,priorAuth:unknown,policy:ScopedStagingPolicy){
  const p=prepareDeferredHandoff(input,response,priorAuth,policy);
  const dossiers=dossierFields.parse(JSON.parse(input.evidence.toString('utf8'))).dossiers.filter(d=>d.sourceRow===p.sourceRow);
  if(dossiers.length!==1)throw Error('Exactly one dossier required');
  const d=dossiers[0];
  const raw=JSON.stringify({schema:1,origin:DEFERRED_STAGING_ORIGIN,records:[{
    protocol:p.protocol,make:p.scope.make,ecu:p.scope.ecuFamily,
    variant:'SCOPE-SHA256:'+p.scopeSha256,code:p.code,
    description:d.proposedTitleRu,source:d.document.url,locator:d.document.artifact.locator,evidence:'candidate'
  }]});
  const intake=inspectIntake(raw);
  const [candidateId,candidate]=intake.unique[0];
  return {handoff:p,candidateId,candidate,batchSha256:intake.batchSha256};
}
// Planning derives only a candidate fingerprint; it neither grants permission nor writes a database row.
export function planScopedStaging(input:ModerationInputs,response:Buffer,priorAuth:unknown,policy:ScopedStagingPolicy){
  const p=derive(input,response,priorAuth,policy);
  return {packetSha256:p.handoff.packetSha256,handoffAuthorizationSha256:p.handoff.authorizationSha256,
    candidateId:p.candidateId,scope:p.handoff.scope,protocol:p.candidate.protocol,code:p.candidate.code,
    database:p.handoff.database,role:p.handoff.role,importAllowed:false,publicationAllowed:false};
}
export function prepareScopedStaging(input:ModerationInputs,response:Buffer,priorAuth:unknown,authInput:unknown,policy:ScopedStagingPolicy){
  const p=derive(input,response,priorAuth,policy);
  const a=authSchema.parse(authInput);
  const {signature,...body}=a;
  const h=p.handoff;
  if(a.packetSha256!==h.packetSha256||a.handoffAuthorizationSha256!==h.authorizationSha256||a.candidateId!==p.candidateId||a.database!==h.database||a.role!==h.role)throw Error('Scoped authorization binding mismatch');
  const now=Date.parse(input.asOf),issued=Date.parse(a.issuedAt),expires=Date.parse(a.expiresAt);
  if(!Number.isFinite(now)||!Number.isFinite(issued)||!Number.isFinite(expires)||issued>now||expires<=now||expires-issued>24*60*60*1000||expires>Date.parse(h.expiresAt))throw Error('Scoped authorization time window invalid');
  const k=createPublicKey(policy.stagingPublicKeyPem),priorKey=createPublicKey(policy.publicKeyPem);
  if(k.asymmetricKeyType!=='ed25519'||k.export({format:'der',type:'spki'}).equals(priorKey.export({format:'der',type:'spki'})))throw Error('Separate trusted Ed25519 staging key required');
  if(!verify(null,scopedStagingAuthorizationBytes(body),k,Buffer.from(signature,'base64')))throw Error('Invalid scoped authorization signature');
  return {...p,authorizationSha256:sha(JSON.stringify([scopedStagingAuthorizationBytes(body).toString('utf8'),signature])),issuedAt:a.issuedAt,expiresAt:a.expiresAt};
}
function normalized(protocol:string,code:string){
  if(protocol.toUpperCase()==='J1939'){
    const m=/^(\d{1,6}):(\d{1,2})$/.exec(code.trim());
    return m&&Number(m[1])<=524287&&Number(m[2])<=31?Number(m[1])+':'+Number(m[2]):null;
  }
  return protocol.toUpperCase()==='UDS'&&/^[a-f0-9]{6}$/i.test(code.trim())?code.trim().toUpperCase():null;
}
export async function insertScopedStaging(db:Db,input:ModerationInputs,response:Buffer,priorAuth:unknown,authInput:unknown,policy:ScopedStagingPolicy){
  const p=prepareScopedStaging(input,response,priorAuth,authInput,policy);
  const h=p.handoff,c=p.candidate;
  if(db.driver!=='pg')throw Error('Real PostgreSQL required');
  return db.tx(async q=>{
    const target=await q.one<{database:string;role:string}>('select current_database() as database, current_user as role');
    if(!target||target.database!==h.database||target.role!==h.role)throw Error('Database identity mismatch');
    await q.query("set local lock_timeout = '5s'");
    await q.query("set local statement_timeout = '30s'");
    await q.query('lock table diagnostic_codes, diagnostic_code_candidates, diagnostic_deferred_handoffs, diagnostic_deferred_staging_links in share row exclusive mode');
    const stored=await q.one<Record<string,unknown>>('select * from diagnostic_deferred_handoffs where packet_sha256=$1',[h.packetSha256]);
    if(!stored)throw Error('Quarantine handoff missing');
    const expected:Record<string,unknown>={packet_sha256:h.packetSha256,response_sha256:h.responseSha256,
      registry_sha256:h.registrySha256,source_row:h.sourceRow,evidence_sha256:h.evidenceSha256,catalog_snapshot_sha256:h.catalogSnapshotSha256,
      protocol:h.protocol,code:h.code,scope_json:JSON.stringify(h.scope),scope_sha256:h.scopeSha256,
      operator_name:h.operator,moderator_name:h.moderator,authorization_sha256:h.authorizationSha256,authorized_database:h.database,authorized_role:h.role};
    if(Object.entries(expected).some(([k,v])=>stored[k]!==v))throw Error('Stored handoff differs from current signed evidence');
    const received=Date.parse(String(stored.received_at));
    if(!Number.isFinite(received)||Date.parse(p.issuedAt)<received)throw Error('Scoped authorization predates handoff receipt');
    if(await q.one('select candidate_id from diagnostic_deferred_staging_links where packet_sha256=$1 or candidate_id=$2',[h.packetSha256,p.candidateId]))throw Error('Handoff already linked');
    for(const table of ['diagnostic_codes','diagnostic_code_candidates','diagnostic_deferred_handoffs'] as const){
      const params=table==='diagnostic_deferred_handoffs'?[h.protocol,h.packetSha256]:[h.protocol];
      const rows=await q.query<{protocol:string;code:string}>('select protocol,code from '+table+' where upper(protocol)=$1'+(params.length===2?' and packet_sha256<>$2':'')+' limit 250001',params);
      if(rows.length>250000)throw Error('Catalog comparison exceeded bound');
      if(rows.some(r=>normalized(r.protocol,r.code)===h.code))throw Error('Live catalog collision: '+table);
    }
    const now=await q.one<{now:string}>('select clock_timestamp()::text as now');
    if(!now||!Number.isFinite(Date.parse(now.now))||Date.parse(now.now)<Date.parse(p.issuedAt)||Date.parse(now.now)>=Date.parse(p.expiresAt))throw Error('Scoped authorization invalid at database');
    const inserted=await q.query<{id:string}>(`insert into diagnostic_code_candidates
      (id,protocol,make,ecu,variant,code,description,source_url,source_locator,input_evidence,origin,first_batch_sha256,review_state)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'candidate',$10,$11,'pending') returning id`,
      [p.candidateId,c.protocol,c.make,c.ecu,c.variant,c.code,c.description,c.source,c.locator,DEFERRED_STAGING_ORIGIN,p.batchSha256]);
    if(inserted.length!==1||inserted[0].id!==p.candidateId)throw Error('Candidate insert not confirmed');
    const link=await q.query<{candidate_id:string}>(`insert into diagnostic_deferred_staging_links
      (candidate_id,packet_sha256,scope_json,scope_sha256,authorization_sha256)
      values ($1,$2,$3,$4,$5) returning candidate_id`,[p.candidateId,h.packetSha256,JSON.stringify(h.scope),h.scopeSha256,p.authorizationSha256]);
    if(link.length!==1||link[0].candidate_id!==p.candidateId)throw Error('Scope link insert not confirmed');
    return {candidateId:p.candidateId,packetSha256:h.packetSha256,status:'scoped_pending',canonicalImportAllowed:false,publicationAllowed:false};
  });
}
