import { createHash,createPublicKey,verify } from 'node:crypto';
import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { prepareScopedStaging, DEFERRED_STAGING_ORIGIN, type ScopedStagingPolicy } from './deferredSitrakScopedStaging.ts';
import type { ModerationInputs } from './deferredSitrakModeration.ts';
import { dtcRevision,type DtcContent } from './sharedDtcCatalog.ts';

const sha=(x:string)=>createHash('sha256').update(x).digest('hex');
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const instant=z.string().datetime({offset:true});
const clean=(max:number)=>z.string().trim().min(1).max(max).refine(v=>!/[\u0000-\u001f\u007f]/.test(v));
const decision=z.object({
  schema:z.literal('traksos.dtc.scoped-canonical-authorization.v1'),
  action:z.literal('accept_unverified_scoped_candidate'),
  candidateId:digest,packetSha256:digest,scopedAuthorizationSha256:digest,
  database:clean(63),role:clean(63),titleEn:clean(250),sourceLicense:clean(250),
  reviewer:clean(120),reason:clean(2000),issuedAt:instant,expiresAt:instant
}).strict();
const signed=decision.extend({signature:z.string().regex(/^[A-Za-z0-9+/]{86}==$/)});
type Decision=z.infer<typeof decision>;
export function scopedCanonicalAuthorizationBytes(value:Decision){
  const d=decision.parse(value);
  return Buffer.from(JSON.stringify([d.schema,d.action,d.candidateId,d.packetSha256,d.scopedAuthorizationSha256,d.database,d.role,d.titleEn,d.sourceLicense,d.reviewer,d.reason,d.issuedAt,d.expiresAt]));
}
export interface CanonicalPolicy extends ScopedStagingPolicy { canonicalPublicKeyPem:string }
export function prepareScopedCanonical(input:ModerationInputs,response:Buffer,priorAuth:unknown,scopedAuth:unknown,canonicalAuth:unknown,policy:CanonicalPolicy){
  const p=prepareScopedStaging(input,response,priorAuth,scopedAuth,policy);
  const a=signed.parse(canonicalAuth),{signature,...body}=a,h=p.handoff,c=p.candidate;
  if(a.candidateId!==p.candidateId||a.packetSha256!==h.packetSha256||a.scopedAuthorizationSha256!==p.authorizationSha256||
    a.database!==h.database||a.role!==h.role)throw Error('Canonical authorization binding mismatch');
  const now=Date.parse(input.asOf),issued=Date.parse(a.issuedAt),expires=Date.parse(a.expiresAt);
  if(!Number.isFinite(now)||!Number.isFinite(issued)||!Number.isFinite(expires)||issued>now||issued<Date.parse(p.issuedAt)||expires<=now||
    expires-issued>86400000||expires>Date.parse(p.expiresAt))throw Error('Canonical authorization time window invalid');
  const key=createPublicKey(policy.canonicalPublicKeyPem);
  const der=key.export({format:'der',type:'spki'});
  if(key.asymmetricKeyType!=='ed25519'||[policy.publicKeyPem,policy.stagingPublicKeyPem].some(k=>der.equals(createPublicKey(k).export({format:'der',type:'spki'}))))throw Error('Separate trusted canonical key required');
  if(!verify(null,scopedCanonicalAuthorizationBytes(body),key,Buffer.from(signature,'base64')))throw Error('Invalid canonical authorization signature');
  const norm=(s:string)=>s.normalize('NFKC').trim().toLowerCase();
  if([h.operator,h.moderator].some(s=>norm(s)===norm(a.reviewer)))throw Error('Separate canonical reviewer required');
  // Do not infer generation, year range or a generic ECU match from a specific observation.
  const ecu=JSON.stringify([c.ecu,c.variant]),keyTuple=[c.protocol,c.make,ecu,c.code];
  const content:DtcContent={
    protocol:c.protocol,make:c.make,ecu,code:c.code,title_en:a.titleEn,title_ru:c.description,
    detail_en:null,detail_ru:null,source_url:c.source,source_license:a.sourceLicense,review_state:'unverified',
    applicability:[{id:sha(JSON.stringify([keyTuple,h.scopeSha256])),vehicle_kind:'truck',
      vehicle_make:h.scope.make,vehicle_model:h.scope.vehicleModel,generation:'',year_from:null,year_to:null,
      component_variant:c.variant,system_name:h.scope.ecuFamily,evidence_url:c.source}]
  };
  return {staging:p,content,revision:dtcRevision(content),authorizationSha256:sha(JSON.stringify([scopedCanonicalAuthorizationBytes(body).toString('utf8'),signature])),
    reviewer:a.reviewer,reason:a.reason,issuedAt:a.issuedAt,expiresAt:a.expiresAt};
}
function normalized(protocol:string,code:string):string|null{
  if(protocol.toUpperCase()==='J1939'){
    const m=/^(\d{1,6}):(\d{1,2})$/.exec(code.trim());
    return m&&Number(m[1])<=524287&&Number(m[2])<=31?Number(m[1])+':'+Number(m[2]):null;
  }
  return protocol.toUpperCase()==='UDS'&&/^[a-f0-9]{6}$/i.test(code.trim())?code.trim().toUpperCase():null;
}
export async function acceptScopedCanonical(db:Db,input:ModerationInputs,response:Buffer,priorAuth:unknown,scopedAuth:unknown,canonicalAuth:unknown,policy:CanonicalPolicy){
  const p=prepareScopedCanonical(input,response,priorAuth,scopedAuth,canonicalAuth,policy);
  const s=p.staging,h=s.handoff,c=s.candidate,d=p.content,a=d.applicability[0],key=[d.protocol,d.make,d.ecu,d.code];
  if(db.driver!=='pg')throw Error('Real PostgreSQL required');
  return db.tx(async q=>{
    const target=await q.one<{database:string;role:string}>('select current_database() as database, current_user as role');
    if(!target||target.database!==h.database||target.role!==h.role)throw Error('Database identity mismatch');
    await q.query("set local lock_timeout = '5s'");
    await q.query("set local statement_timeout = '30s'");
    await q.query('lock table diagnostic_codes, diagnostic_code_candidates, diagnostic_deferred_handoffs, diagnostic_deferred_staging_links, diagnostic_deferred_canonical_links in share row exclusive mode');
    const pending=await q.one<Record<string,unknown>>('select * from diagnostic_code_candidates where id=$1 for update',[s.candidateId]);
    const link=await q.one<Record<string,unknown>>('select * from diagnostic_deferred_staging_links where candidate_id=$1',[s.candidateId]);
    const inbox=await q.one<Record<string,unknown>>('select * from diagnostic_deferred_handoffs where packet_sha256=$1',[h.packetSha256]);
    const expectedCandidate={id:s.candidateId,protocol:c.protocol,make:c.make,ecu:c.ecu,variant:c.variant,code:c.code,description:c.description,
      source_url:c.source,source_locator:c.locator,input_evidence:'candidate',origin:DEFERRED_STAGING_ORIGIN,first_batch_sha256:s.batchSha256,review_state:'pending'};
    const expectedLink={candidate_id:s.candidateId,packet_sha256:h.packetSha256,scope_json:JSON.stringify(h.scope),scope_sha256:h.scopeSha256,authorization_sha256:s.authorizationSha256};
    const expectedInbox={packet_sha256:h.packetSha256,response_sha256:h.responseSha256,registry_sha256:h.registrySha256,source_row:h.sourceRow,
      evidence_sha256:h.evidenceSha256,catalog_snapshot_sha256:h.catalogSnapshotSha256,protocol:h.protocol,code:h.code,scope_json:JSON.stringify(h.scope),
      scope_sha256:h.scopeSha256,operator_name:h.operator,moderator_name:h.moderator,authorization_sha256:h.authorizationSha256,authorized_database:h.database,authorized_role:h.role};
    if(!pending||Object.entries(expectedCandidate).some(([k,v])=>pending[k]!==v))throw Error('Pending candidate missing or changed');
    if(!link||Object.entries(expectedLink).some(([k,v])=>link[k]!==v))throw Error('Scoped staging link missing or changed');
    if(!inbox||Object.entries(expectedInbox).some(([k,v])=>inbox[k]!==v))throw Error('Quarantine handoff missing or changed');
    const linked=Date.parse(String(link.linked_at));
    if(!Number.isFinite(linked)||Date.parse(p.issuedAt)<linked)throw Error('Canonical authorization predates staging link');
    if(await q.one('select candidate_id from diagnostic_deferred_canonical_links where candidate_id=$1',[s.candidateId]))throw Error('Candidate already transferred');
    for(const table of ['diagnostic_codes','diagnostic_code_candidates','diagnostic_deferred_handoffs'] as const){
      const exclude=table==='diagnostic_code_candidates'?' and id<>$2':table==='diagnostic_deferred_handoffs'?' and packet_sha256<>$2':'';
      const params=exclude?[d.protocol,table==='diagnostic_code_candidates'?s.candidateId:h.packetSha256]:[d.protocol];
      const rows=await q.query<{protocol:string;code:string}>('select protocol,code from '+table+' where upper(protocol)=$1'+exclude+' limit 250001',params);
      if(rows.length>250000)throw Error('Catalog comparison exceeded bound');
      if(rows.some(r=>normalized(r.protocol,r.code)===d.code))throw Error('Live catalog collision: '+table);
    }
    const now=await q.one<{now:string}>('select clock_timestamp()::text as now');
    if(!now||!Number.isFinite(Date.parse(now.now))||Date.parse(now.now)<Date.parse(p.issuedAt)||Date.parse(now.now)>=Date.parse(p.expiresAt))throw Error('Canonical authorization invalid at database');
    const inserted=await q.query<{code:string}>("insert into diagnostic_codes(protocol,make,ecu,code,title_en,title_ru,source_url,source_license,review_state) values ($1,$2,$3,$4,$5,$6,$7,$8,'unverified') returning code",[...key,d.title_en,d.title_ru,d.source_url,d.source_license]);
    if(inserted.length!==1||inserted[0].code!==d.code)throw Error('Canonical insert not confirmed');
    const app=await q.query<{id:string}>("insert into diagnostic_code_applicability(id,protocol,make,ecu,code,vehicle_kind,vehicle_make,vehicle_model,generation,year_from,year_to,component_variant,system_name,evidence_url) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id",[a.id,...key,a.vehicle_kind,a.vehicle_make,a.vehicle_model,a.generation,a.year_from,a.year_to,a.component_variant,a.system_name,a.evidence_url]);
    if(app.length!==1||app[0].id!==a.id)throw Error('Applicability insert not confirmed');
    const provenance=await q.query<{candidate_id:string}>('insert into diagnostic_deferred_canonical_links(candidate_id,protocol,make,ecu,code,scope_json,scope_sha256,content_sha256,authorization_sha256) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning candidate_id',[s.candidateId,...key,JSON.stringify(h.scope),h.scopeSha256,p.revision,p.authorizationSha256]);
    if(provenance.length!==1||provenance[0].candidate_id!==s.candidateId)throw Error('Canonical provenance insert not confirmed');
    await q.query("insert into diagnostic_code_review_log(candidate_id,decision,reviewer,reason,canonical_protocol,canonical_make,canonical_ecu,canonical_code) values ($1,'accepted',$2,$3,$4,$5,$6,$7)",[s.candidateId,p.reviewer,p.reason,...key]);
    const updated=await q.query<{id:string}>("update diagnostic_code_candidates set review_state='accepted' where id=$1 and review_state='pending' returning id",[s.candidateId]);
    if(updated.length!==1||updated[0].id!==s.candidateId)throw Error('Candidate transition not confirmed');
    return {candidateId:s.candidateId,canonicalKey:key,revision:p.revision,status:'unverified_scoped',publicationAllowed:false};
  });
}
