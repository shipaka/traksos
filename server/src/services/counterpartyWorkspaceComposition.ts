import type { Db } from '../db/index.ts';
import type { KeyObject } from 'node:crypto';
import { z } from 'zod';
import { createCounterpartyReviewComposition, type CounterpartyReviewCompositionConfig } from './counterpartyReviewComposition.ts';
import { createPgInvoiceApprovalAuthority } from './counterpartyInvoiceApprovalAuthority.ts';
import { createSignedInvoiceGrantApproval, type InvoiceApprovalConfig, type InvoiceApprovalEnvelope } from './counterpartyInvoiceGrantApproval.ts';
import { applyPgInvoiceGrant, type InvoiceGrantCommand } from './counterpartyInvoiceGrantStore.ts';
import { counterpartyKeyFingerprint } from './counterpartyCurrentAuthority.ts';
import type { TochkaCounterpartyReviewDeps } from './tochkaCounterpartyReview.ts';

export interface WorkspaceGrantBinding {
  scopeId:string;action:'issue'|'revoke';authorityId:string;publicKey:KeyObject;maxAgeMs:number;
}
export interface CounterpartyWorkspaceConfig {
  enabled:true;
  review:CounterpartyReviewCompositionConfig;
  grants?:{enabled:false}|{enabled:true;deployment:string;bindings:readonly WorkspaceGrantBinding[];maxConcurrentWrites:number};
}
export interface CounterpartyWorkspace {
  readonly review:TochkaCounterpartyReviewDeps;
  readonly applyGrant?: (command:InvoiceGrantCommand,envelope:InvoiceApprovalEnvelope)=>Promise<string>;
}
const opaque=z.string().regex(/^[A-Za-z0-9._:-]{1,120}$/);
const uuid=z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const hash=z.string().regex(/^[a-f0-9]{64}$/);
const action=z.enum(['issue','revoke']);
const epoch=z.string().regex(/^(0|[1-9][0-9]{0,18})$/).refine(v=>BigInt(v)<9223372036854775807n);
const commandSchema=z.object({
  target:z.object({actorId:uuid,sessionHash:hash,paymentId:uuid,orderId:uuid,scopeId:uuid,
    counterpartyId:z.string().max(80),snapshotDigest:hash}).strict(),
  expectedEpoch:epoch,action,expiresAt:z.string().max(30).nullable(),approvalId:uuid,
}).strict();
const bindingKey=(scope:string,action:string)=>scope+':'+action;

/** Internal composition only; one per server instance. No caller-supplied
 * approval callback, signer, DB policy or evidence-key inventory. The same
 * review registry supplies both the evidence readers and the key separation
 * inventory. No HTTP grant endpoint or app mount is introduced.
 */
export function createCounterpartyWorkspace(db:Db,config?:CounterpartyWorkspaceConfig|{enabled:false}):CounterpartyWorkspace|undefined{
  if(config?.enabled!==true)return undefined;
  if(db.driver!=='pg')throw Error('Counterparty workspace requires PostgreSQL');
  if(config.review?.enabled!==true||!Array.isArray(config.review.bindings))
    throw Error('Explicit counterparty review configuration required');
  const reviewConfig:CounterpartyReviewCompositionConfig={
    ...config.review,bindings:config.review.bindings.map(b=>({...b,authority:{...b.authority}})),
  };
  const review=createCounterpartyReviewComposition(db,reviewConfig)!;
  const grants=config.grants;
  if(grants?.enabled!==true)return Object.freeze({review});
  const {deployment,maxConcurrentWrites}=grants;
  if(!opaque.safeParse(deployment).success||!Number.isInteger(maxConcurrentWrites)||
     maxConcurrentWrites<1||maxConcurrentWrites>8||!Array.isArray(grants.bindings)||
     !grants.bindings.length||grants.bindings.length>256)throw Error('Invalid workspace grant configuration');
  const evidencePublicKeys=reviewConfig.bindings.flatMap(b=>[b.publicKey,b.authority.publicKey]);
  const reviewScopes=new Set(reviewConfig.bindings.map(b=>b.scopeId));
  const policies=new Map<string,InvoiceApprovalConfig>();
  // Different independent signer IDs must not share a private key, even
  // across scopes. Reuse by the same named authority is explicitly permitted.
  const keyOwners=new Map<string,string>();
  for(const b of grants.bindings){
    if(!uuid.safeParse(b.scopeId).success||!action.safeParse(b.action).success||
       !opaque.safeParse(b.authorityId).success||!Number.isSafeInteger(b.maxAgeMs)||
       b.maxAgeMs<1||b.maxAgeMs>60000||(b.action==='issue'&&!reviewScopes.has(b.scopeId)))
      throw Error('Invalid workspace grant binding');
    const k=bindingKey(b.scopeId,b.action);
    if(policies.has(k))throw Error('Duplicate workspace grant binding');
    const fp=counterpartyKeyFingerprint(b.publicKey),owner=keyOwners.get(fp);
    if(owner!==undefined&&owner!==b.authorityId)throw Error('Approval key shared by different authorities');
    keyOwners.set(fp,b.authorityId);
    const authorizeCurrent=createPgInvoiceApprovalAuthority({enabled:true,deployment,
      approvalPublicKey:b.publicKey,evidencePublicKeys});
    policies.set(k,Object.freeze({enabled:true,deployment,authorityId:b.authorityId,publicKey:b.publicKey,
      scopeIds:Object.freeze([b.scopeId]),actions:Object.freeze([b.action]),maxAgeMs:b.maxAgeMs,authorizeCurrent}));
  }
  let active=0;
  async function applyGrant(input:InvoiceGrantCommand,envelope:InvoiceApprovalEnvelope):Promise<string>{
    const parsed=commandSchema.safeParse(input);
    if(!parsed.success)throw Error('Invalid workspace grant command');
    const command=parsed.data;
    const policy=policies.get(bindingKey(command.target.scopeId,command.action));
    if(!policy)throw Error('Workspace grant binding unavailable');
    if(active>=maxConcurrentWrites)throw Error('Workspace grant capacity unavailable');
    // No queue or retry at this layer. Hold slot through actual transaction
    // settlement including driver retries. Signed envelope is copied by Y/Z.
    active++;
    try{
      const approve=createSignedInvoiceGrantApproval(policy,envelope);
      return await applyPgInvoiceGrant(db,command,approve);
    }finally{active--;}
  }
  return Object.freeze({review,applyGrant});
}
