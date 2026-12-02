import {createHash,verify,type KeyObject} from 'node:crypto';
import {z} from 'zod';
import {buildExpenseManifest,expenseManifestMatches} from './externalCostManifest.ts';
import type {ExpenseScope} from './externalCostEvidence.ts';

const id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/);
const opaque=z.string().min(1).max(128).refine(x=>x.trim()===x&&!/[\x00-\x1f\x7f]/.test(x));
const amount=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const schema=z.object({
  version:z.literal('external-expense-day-v1'),
  sourceId:id,keyId:id,packageId:id,
  scope:z.object({accountingKey:id,serviceKey:id,currency:z.string().regex(/^[A-Z]{3}$/)}).strict(),
  day:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  postings:z.array(z.object({operationKey:opaque,sourceRef:opaque,state:z.literal('reconciled'),
    category:z.enum(['fixed','variable','unclassified']),kind:z.enum(['charge','credit']),amountMinor:amount}).strict()).max(200),
  manifest:z.object({count:amount.max(200),chargesMinor:amount,creditsMinor:amount,digest:z.string().regex(/^[a-f0-9]{64}$/)}).strict(),
  usage:z.object({unit:opaque,count:amount}).strict().nullable(),
}).strict();
export type SignedExpensePayload=z.infer<typeof schema>;
/** Trusted server configuration, never supplied by an uploaded file or browser.
 * Each key is authorized for the exact canonical accounting scope. */
export type ExpenseExportTrust={sourceId:string;keyId:string;publicKey:KeyObject;scope:ExpenseScope;enabled:boolean};
export type VerifiedExpensePackage={status:'verified';payload:SignedExpensePayload;payloadDigest:string}
  |{status:'rejected';reason:'size'|'trust'|'signature'|'schema'|'scope'|'day'|'manifest'};
const MAX_BYTES=256*1024;
function validDay(s:string){
  const n=Date.parse(s+'T00:00:00Z');
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===s;
}

/** Detached Ed25519 over exact UTF-8 bytes. No keys or URLs from the package.
 * The signature proves the configured accounting exporter authored the bytes,
 * not that a provider invoice was genuine or its day coverage complete.
 */
export function verifyExpensePackage(bytes:Uint8Array,signature:Uint8Array,trust:ExpenseExportTrust,asOfDay:string):VerifiedExpensePackage{
  if(!(bytes instanceof Uint8Array)||bytes.byteLength<1||bytes.byteLength>MAX_BYTES||
    !(signature instanceof Uint8Array)||signature.byteLength!==64)return {status:'rejected',reason:'size'};
  if(!trust?.enabled||trust.publicKey?.type!=='public'||trust.publicKey.asymmetricKeyType!=='ed25519')
    return {status:'rejected',reason:'trust'};
  // Copy to prevent mutation of the verified bytes by the caller.
  const data=Buffer.from(bytes),sig=Buffer.from(signature);
  try{if(!verify(null,data,trust.publicKey,sig))return {status:'rejected',reason:'signature'};}
  catch{return {status:'rejected',reason:'signature'};}
  let raw:unknown;
  try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(data));}
  catch{return {status:'rejected',reason:'schema'};}
  const parsed=schema.safeParse(raw);
  if(!parsed.success)return {status:'rejected',reason:'schema'};
  const p=parsed.data;
  if(p.sourceId!==trust.sourceId||p.keyId!==trust.keyId)return {status:'rejected',reason:'trust'};
  if(!trust.scope||p.scope.accountingKey!==trust.scope.accountingKey||p.scope.serviceKey!==trust.scope.serviceKey||
    p.scope.currency!==trust.scope.currency)return {status:'rejected',reason:'scope'};
  if(!validDay(asOfDay)||!validDay(p.day)||p.day>=asOfDay)return {status:'rejected',reason:'day'};
  if(!expenseManifestMatches(p.manifest,buildExpenseManifest({...p.scope,day:p.day},p.postings)))
    return {status:'rejected',reason:'manifest'};
  return {status:'verified',payload:p,payloadDigest:createHash('sha256').update(data).digest('hex')};
}
