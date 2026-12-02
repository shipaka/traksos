import { verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import type { Queryable } from '../db/index.ts';
import { counterpartyKeyFingerprint } from './counterpartyCurrentAuthority.ts';
import { invoiceGrantCommandDigest, type InvoiceGrantApproval } from './counterpartyInvoiceGrantStore.ts';

const opaque=z.string().regex(/^[A-Za-z0-9._:-]{1,120}$/);
const uuid=z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const hash=z.string().regex(/^[a-f0-9]{64}$/);
const instant=z.string().refine(v=>{
  const n=Date.parse(v);return Number.isFinite(n)&&new Date(n).toISOString()===v;
});
const action=z.enum(['issue','revoke']);
const epoch=z.string().regex(/^[1-9][0-9]{0,18}$/).refine(v=>BigInt(v)<=9223372036854775807n);
const schema=z.object({
  format:z.literal('traksos-invoice-grant-approval-v2'),
  deployment:opaque,authorityId:opaque,keyFingerprint:hash,authorityEpoch:epoch,
  approvalId:uuid,scopeId:uuid,action,commandDigest:hash,
  issuedAt:instant,expiresAt:instant,
}).strict();
export type SignedInvoiceGrantDecision=z.infer<typeof schema>;
export interface InvoiceApprovalEnvelope {payload:Uint8Array;signature:Uint8Array}
export interface InvoiceApprovalConfig {
  enabled:true;
  deployment:string;authorityId:string;publicKey:KeyObject;
  scopeIds:readonly string[];actions:readonly ('issue'|'revoke')[];
  maxAgeMs:number;
  // Independently validate the current decision authority, deployment,
  // key revocation, exact scope and action using canonical locked state.
  // No network I/O; no echo of a caller-supplied approval.
  authorizeCurrent:(q:Queryable,decision:Readonly<SignedInvoiceGrantDecision>)=>Promise<boolean>;
}
const MAX_BYTES=4096,MAX_WINDOW=60_000,MAX_SCOPES=256;
const disabled:InvoiceGrantApproval=async()=>null;

/** Bind ONE independently issued signed decision to the existing CAS writer.
 * No signing key, approval issuance, client endpoint or implicit permission.
 * Invoke through applyPgInvoiceGrant: both consumption and grant mutation
 * must commit together. Do not call with a nontransactional pool.
 */
export function createSignedInvoiceGrantApproval(config:InvoiceApprovalConfig|{enabled:false}|undefined,
  envelope:InvoiceApprovalEnvelope):InvoiceGrantApproval{
  if(config?.enabled!==true)return disabled;
  const {deployment,authorityId,publicKey,maxAgeMs,authorizeCurrent}=config;
  const fingerprint=counterpartyKeyFingerprint(publicKey);
  if(!opaque.safeParse(deployment).success||!opaque.safeParse(authorityId).success||
    !Number.isSafeInteger(maxAgeMs)||maxAgeMs<1||maxAgeMs>MAX_WINDOW||
    typeof authorizeCurrent!=='function'||!Array.isArray(config.scopeIds)||!config.scopeIds.length||
    config.scopeIds.length>MAX_SCOPES||config.scopeIds.some(s=>!uuid.safeParse(s).success)||
    !Array.isArray(config.actions)||!config.actions.length||config.actions.length>2||
    config.actions.some(a=>!action.safeParse(a).success))throw Error('Invalid invoice approval configuration');
  const scopes=new Set(config.scopeIds),actions=new Set(config.actions);
  if(scopes.size!==config.scopeIds.length||actions.size!==config.actions.length)
    throw Error('Duplicate invoice approval policy');
  let decision:Readonly<SignedInvoiceGrantDecision>;
  try{
    if(!envelope||!(envelope.payload instanceof Uint8Array)||!(envelope.signature instanceof Uint8Array)||
      envelope.payload.byteLength<1||envelope.payload.byteLength>MAX_BYTES||envelope.signature.byteLength!==64)return disabled;
    const payload=Buffer.from(envelope.payload),signature=Buffer.from(envelope.signature);
    if(!verify(null,payload,publicKey,signature))return disabled;
    const parsed=schema.safeParse(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(payload)));
    if(!parsed.success)return disabled;
    decision=Object.freeze(parsed.data);
  }catch{return disabled;}
  const issued=Date.parse(decision.issuedAt),expires=Date.parse(decision.expiresAt);
  if(decision.deployment!==deployment||decision.authorityId!==authorityId||decision.keyFingerprint!==fingerprint||
    !scopes.has(decision.scopeId)||!actions.has(decision.action)||expires<=issued||expires-issued>maxAgeMs)return disabled;
  return async(q,c)=>{
    const digest=invoiceGrantCommandDigest(c);
    if(c.approvalId!==decision.approvalId||c.target.scopeId!==decision.scopeId||
       c.action!==decision.action||digest!==decision.commandDigest)return null;
    if(await authorizeCurrent(q,decision)!==true)return null;
    // The unique approval ID is global within this DB, even across scopes,
    // deployments and rotated keys. Expiry is evaluated at consumption.
    // A conflict never acknowledges success or extends the decision.
    const row=await q.one<{approvalId:string;commandDigest:string}>(`
      insert into counterparty_grant_approval_consumptions
        (approval_id,deployment,authority_id,key_fingerprint,scope_id,action,command_digest,issued_at,expires_at,authority_epoch)
      select $1::uuid,$2,$3,$4,$5::uuid,$6,$7,$8::timestamptz,$9::timestamptz,$11::bigint
      where $8::timestamptz<=clock_timestamp() and $9::timestamptz>clock_timestamp()
        and $9::timestamptz>$8::timestamptz
        and $9::timestamptz-$8::timestamptz <= $10::integer*interval '1 millisecond'
      on conflict (approval_id) do nothing
      returning approval_id::text as "approvalId", command_digest as "commandDigest"
    `,[decision.approvalId,deployment,authorityId,fingerprint,decision.scopeId,decision.action,
      digest,decision.issuedAt,decision.expiresAt,maxAgeMs,decision.authorityEpoch]);
    return row?.approvalId===decision.approvalId&&row.commandDigest===digest?
      {approvalId:row.approvalId,commandDigest:row.commandDigest}:null;
  };
}
