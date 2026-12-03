import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto';
import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { buildDeferredModeration, inspectDeferredModerationResponse, type ModerationInputs } from './deferredSitrakModeration.ts';

const sha=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const name=z.string().regex(/^[a-z][a-z0-9_]{0,62}$/);
const instant=z.string().datetime({offset:true});
const authorizationBody=z.object({
  schema:z.literal('traksos.dtc.staging-handoff-authorization.v1'),
  packetSha256:digest,responseSha256:digest,
  database:name,role:name,issuedAt:instant,expiresAt:instant,
  action:z.literal('insert_quarantined_handoff')
}).strict();
const authorization=authorizationBody.extend({signature:z.string().regex(/^[A-Za-z0-9+/]{86}==$/)});
type AuthBody=z.infer<typeof authorizationBody>;
export function handoffAuthorizationBytes(a:AuthBody){
  const v=authorizationBody.parse(a);
  return Buffer.from(JSON.stringify([v.schema,v.packetSha256,v.responseSha256,v.database,v.role,v.issuedAt,v.expiresAt,v.action]));
}
export interface HandoffPolicy { database:string; role:string; publicKeyPem:string }
function normalize(protocol:string,code:string):string|null{
  if(protocol.toUpperCase()==='J1939'){
    const m=/^(\d{1,6}):(\d{1,2})$/.exec(code.trim());
    if(!m||Number(m[1])>524287||Number(m[2])>31)return null;
    return Number(m[1])+':'+Number(m[2]);
  }
  if(protocol.toUpperCase()==='UDS')return /^[0-9a-f]{6}$/i.test(code.trim())?code.trim().toUpperCase():null;
  return null;
}
export function prepareDeferredHandoff(input:ModerationInputs,responseBytes:Buffer,authInput:unknown,policy:HandoffPolicy){
  const database=name.parse(policy.database),role=name.parse(policy.role);
  if(!database.endsWith('_sandbox')&&!database.endsWith('_staging'))throw Error('Explicit isolated database name required');
  const response:unknown=JSON.parse(responseBytes.toString('utf8'));
  const inspected=inspectDeferredModerationResponse(input,response);
  if(inspected.status!=='manual_staging_review_recommended'||inspected.blockers.length)throw Error('Current manual staging recommendation required');
  const packet=buildDeferredModeration(input).packets.find(p=>p.packetSha256===inspected.packetSha256);
  if(!packet)throw Error('Current packet missing');
  const auth=authorization.parse(authInput);
  const {signature,...body}=auth;
  if(auth.database!==database||auth.role!==role||auth.packetSha256!==packet.packetSha256||auth.responseSha256!==sha(responseBytes))throw Error('Authorization binding mismatch');
  const now=Date.parse(input.asOf),issued=Date.parse(auth.issuedAt),expires=Date.parse(auth.expiresAt);
  if(!Number.isFinite(now)||!Number.isFinite(issued)||!Number.isFinite(expires)||issued>now||expires<=now||expires-issued>24*60*60*1000||issued<Date.parse(inspected.response.reviewedAt))throw Error('Authorization time window invalid');
  const key=createPublicKey(policy.publicKeyPem);
  if(key.asymmetricKeyType!=='ed25519'||!verifySignature(null,handoffAuthorizationBytes(body),key,Buffer.from(signature,'base64')))throw Error('Invalid authorization signature');
  const protocol=packet.proposal.proposed.protocol;
  const code=normalize(protocol,packet.proposal.proposed.code);
  if(!code)throw Error('Unsupported code');
  const scope=packet.proposal.scope;
  const scopeSha256=sha(JSON.stringify([scope.make,scope.vehicleModel,scope.ecuManufacturer,scope.ecuFamily,scope.partNumber,scope.softwareVersion]));
  return {database,role,packetSha256:packet.packetSha256,responseSha256:auth.responseSha256,sourceRow:packet.sourceRow,
    registrySha256:packet.bindings.registrySha256,evidenceSha256:packet.bindings.evidenceSha256,
    catalogSnapshotSha256:packet.bindings.catalogSnapshotSha256,protocol,code,scope,scopeSha256,
    operator:packet.operatorRecommendation.operator,moderator:inspected.response.moderator,
    authorizationSha256:sha(JSON.stringify([handoffAuthorizationBytes(body).toString('utf8'),signature])),
    expiresAt:auth.expiresAt,publicationAllowed:false as const,canonicalImportAllowed:false as const};
}
type Prepared=ReturnType<typeof prepareDeferredHandoff>;
interface ExistingCode { protocol:string;code:string }
const MAX_COMPARE_ROWS=250000;
async function checkAndInsert(db:Db,p:Prepared){
  if(db.driver!=='pg')throw Error('Real PostgreSQL required for transactional handoff');
  return db.tx(async q=>{
    const target=await q.one<{database:string;role:string;now:string}>('select current_database() as database, current_user as role, clock_timestamp()::text as now');
    if(!target||target.database!==p.database||target.role!==p.role)throw Error('Database identity mismatch');
    const databaseNow=Date.parse(target.now);
    if(!Number.isFinite(databaseNow)||databaseNow>=Date.parse(p.expiresAt))throw Error('Authorization expired at database');
    // Keep transaction short; ordinary concurrent inserts/updates on these tables must wait.
    await q.query("set local lock_timeout = '5s'");
    await q.query("set local statement_timeout = '30s'");
    await q.query('lock table diagnostic_codes, diagnostic_code_candidates, diagnostic_deferred_handoffs in share row exclusive mode');
    const replay=await q.one<{packet_sha256:string}>('select packet_sha256 from diagnostic_deferred_handoffs where registry_sha256=$1 and source_row=$2',[p.registrySha256,p.sourceRow]);
    if(replay)throw Error('Source row already handed off; reconcile manually');
    for(const table of ['diagnostic_codes','diagnostic_code_candidates','diagnostic_deferred_handoffs'] as const){
      const rows=await q.query<ExistingCode>('select protocol,code from '+table+' where upper(protocol)=$1 limit 250001',[p.protocol]);
      if(rows.length>MAX_COMPARE_ROWS)throw Error('Catalog comparison exceeded bound');
      if(rows.some(r=>normalize(r.protocol,r.code)===p.code))throw Error('Live catalog collision: '+table);
    }
    const current=await q.one<{now:string}>('select clock_timestamp()::text as now');
    if(!current||!Number.isFinite(Date.parse(current.now))||Date.parse(current.now)>=Date.parse(p.expiresAt))throw Error('Authorization expired before insert');
    const inserted=await q.query<{packet_sha256:string}>(`insert into diagnostic_deferred_handoffs
      (packet_sha256,response_sha256,registry_sha256,source_row,evidence_sha256,catalog_snapshot_sha256,
       protocol,code,scope_json,scope_sha256,operator_name,moderator_name,authorization_sha256,authorized_database,authorized_role)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
      returning packet_sha256`,[p.packetSha256,p.responseSha256,p.registrySha256,p.sourceRow,p.evidenceSha256,p.catalogSnapshotSha256,
      p.protocol,p.code,JSON.stringify(p.scope),p.scopeSha256,p.operator,p.moderator,p.authorizationSha256,p.database,p.role]);
    if(inserted.length!==1||inserted[0].packet_sha256!==p.packetSha256)throw Error('Handoff insert not confirmed');
    return {packetSha256:p.packetSha256,sourceRow:p.sourceRow,status:'quarantined_handoff_pending' as const,canonicalImportAllowed:false,publicationAllowed:false};
  });
}
export async function insertDeferredHandoff(db:Db,input:ModerationInputs,responseBytes:Buffer,authInput:unknown,policy:HandoffPolicy){
  return checkAndInsert(db,prepareDeferredHandoff(input,responseBytes,authInput,policy));
}
