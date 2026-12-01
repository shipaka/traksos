import {createHash,verify,type KeyObject} from 'node:crypto';
import {STRUCTURED_TARIFF_EDITION,isTariffRuleId,validTariffRule,type ApprovedTariffCandidate,type TariffRuleId,type TariffScalar} from './structuredTariffAudit.ts';

import {decodeOfferBindings,type OfferBinding} from './tariffOfferBinding.ts';

const SCHEMA='traksos-signed-tariff-reference-v1';
const BOUND_SCHEMA='traksos-signed-tariff-reference-v2';
const MAX_BYTES=32_768;
export interface TariffReferenceTrust {
  // Provisioned independently of the payload by trusted server composition.
  scope:string;
  keyId:string;
  publicKey:KeyObject;
  pinnedSha256:string;
}
export interface SignedTariffEnvelope {payload:string; signature:string}
type Failure='unconfigured'|'invalid_envelope'|'digest_mismatch'|'signature_invalid'|'invalid_reference'|'outside_validity';
type Verified={status:'verified';reference:ApprovedTariffCandidate;expiresAt:string;digest:string;offerBindings:OfferBinding[]|null};
type Result=Verified|{status:Failure};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const token=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
function timestamp(x:unknown):x is string {
  if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x))return false;
  const d=new Date(x);
  return Number.isFinite(d.getTime())&&d.toISOString()===x;
}
export function verifyTariffReference(envelope:unknown,trust:TariffReferenceTrust|null,at:Date):Result{
  if(!trust||!token(trust.scope)||!token(trust.keyId)||!/^[a-f0-9]{64}$/.test(trust.pinnedSha256)||
    trust.publicKey?.type!=='public'||trust.publicKey.asymmetricKeyType!=='ed25519')return {status:'unconfigured'};
  if(!object(envelope)||!exact(envelope,['payload','signature'])||typeof envelope.payload!=='string'||
    envelope.payload.length>MAX_BYTES||Buffer.byteLength(envelope.payload,'utf8')>MAX_BYTES||
    typeof envelope.signature!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(envelope.signature))return {status:'invalid_envelope'};
  const bytes=Buffer.from(envelope.payload,'utf8'),sig=Buffer.from(envelope.signature,'base64');
  if(sig.length!==64||sig.toString('base64')!==envelope.signature)return {status:'invalid_envelope'};
  const digest=createHash('sha256').update(bytes).digest('hex');
  if(digest!==trust.pinnedSha256)return {status:'digest_mismatch'};
  try{if(!verify(null,bytes,trust.publicKey,sig))return {status:'signature_invalid'};}
  catch{return {status:'signature_invalid'};}
  let p:unknown;
  try{p=JSON.parse(envelope.payload);}catch{return {status:'invalid_reference'};}
  if(!object(p))return {status:'invalid_reference'};
  const bound=p.schema===BOUND_SCHEMA;
  const keys=['schema','scope','keyId','approvalRef','approvedAt','effectiveAt','expiresAt','rulesSchema','values'];
  if(bound)keys.push('offerBindings');
  if(!exact(p,keys)||(p.schema!==SCHEMA&&!bound)||p.scope!==trust.scope||p.keyId!==trust.keyId||!token(p.approvalRef)||
    p.rulesSchema!==STRUCTURED_TARIFF_EDITION||!timestamp(p.approvedAt)||!timestamp(p.effectiveAt)||!timestamp(p.expiresAt)||
    !object(p.values)||Object.keys(p.values).length===0)return {status:'invalid_reference'};
  const offerBindings=bound?decodeOfferBindings(p.offerBindings):null;
  if(bound&&!offerBindings)return {status:'invalid_reference'};
  const values:Partial<Record<TariffRuleId,TariffScalar>>={};
  for(const [id,value] of Object.entries(p.values)){
    if(!isTariffRuleId(id)||!validTariffRule(id,value))return {status:'invalid_reference'};
    values[id]=value;
  }
  const now=at.getTime(), approved=Date.parse(p.approvedAt),effective=Date.parse(p.effectiveAt),expires=Date.parse(p.expiresAt);
  if(approved>effective||effective>=expires)return {status:'invalid_reference'};
  if(!Number.isFinite(now)||now<effective||now>=expires)return {status:'outside_validity'};
  return {status:'verified',digest,expiresAt:p.expiresAt,offerBindings,reference:{
    schema:STRUCTURED_TARIFF_EDITION,approvalRef:p.approvalRef,effectiveAt:p.effectiveAt,values,
  }};
}
