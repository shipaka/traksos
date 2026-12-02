import {isStoQuoteFresh} from './stoCatalogQuoteView.ts';
import {catalogDraft,makeCatalogReplace,sameCatalogOwner,type CatalogOwnerScope,type CatalogView,type CatalogDraftItem} from './stoServiceCatalogEditorModel.ts';

type Body=ReturnType<typeof makeCatalogReplace>;
type Lookup=Readonly<{expectedVersion:number;requestKey:string;commandDigest:string}>;
type Sealed=Readonly<{version:1;iv:string;ciphertext:string}>;
type Envelope=Readonly<{version:1;scope:CatalogOwnerScope;lookup:Lookup}>;
type Receipt=Readonly<{kind:'not_observed';centerId:string}|{kind:'observed';centerId:string;requestKey:string;revision:string;fingerprint:string}>;
/** Structural subset of existing STO sealed session storage. Use a distinct,
 * trusted catalog-purpose slot in that store; do not reuse a booking slot.
 * reserve must commit atomically before resolving, never overwrite. */
export interface StoCatalogRecoveryStorage{
  reserve(slot:string,sealed:Sealed):Promise<Sealed>;
  read(slot:string):Promise<Sealed|null>;
  removeExact(slot:string,sealed:Sealed):Promise<boolean>;
}
export type StoCatalogRecoveryFence=Readonly<{
  slot:string;scope:CatalogOwnerScope;key:CryptoKey;
  isCurrent:()=>boolean;canWrite:()=>boolean;canReadReceipt:()=>boolean;
}>;
const keys=(v:unknown,k:string)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===k;
const hex=(v:unknown,n:number):v is string=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const toHex=(v:Uint8Array)=>Array.from(v,x=>x.toString(16).padStart(2,'0')).join('');
const fromHex=(v:string)=>Uint8Array.from(v.match(/../g)??[],x=>parseInt(x,16));
function ensure(v:unknown):asserts v{if(!v)throw Error('catalog recovery unavailable');}
function current(f:StoCatalogRecoveryFence,kind:'write'|'receipt'){
  ensure(/^[A-Za-z0-9_-]{16,128}$/.test(f.slot)&&sameCatalogOwner(f.scope,f.scope)&&
    f.isCurrent()===true&&(kind==='write'?f.canWrite():f.canReadReceipt())===true&&
    f.key.type==='secret'&&!f.key.extractable&&f.key.algorithm.name==='AES-GCM'&&
    (f.key.algorithm as AesKeyAlgorithm).length===256&&f.key.usages.includes('encrypt')&&f.key.usages.includes('decrypt'));
}
const scopeCopy=(s:CatalogOwnerScope)=>({actorId:s.actorId,centerId:s.centerId,sessionEpoch:s.sessionEpoch,authorityEpoch:s.authorityEpoch});
const fixedFence=(f:StoCatalogRecoveryFence)=>Object.freeze({...f,scope:Object.freeze(scopeCopy(f.scope))});
function lookup(raw:unknown):Lookup{
  ensure(keys(raw,'commandDigest,expectedVersion,requestKey'));
  const v=raw as Lookup;
  ensure(Number.isSafeInteger(v.expectedVersion)&&v.expectedVersion>=0&&v.expectedVersion<Number.MAX_SAFE_INTEGER&&
    typeof v.requestKey==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(v.requestKey)&&hex(v.commandDigest,64));
  return Object.freeze({expectedVersion:v.expectedVersion,requestKey:v.requestKey,commandDigest:v.commandDigest});
}
/** Exact canonical tuple encoding shared with server; all items came from
 * makeCatalogReplace or a decoded canonical current snapshot. */
export async function catalogRecoveryDigest(centerId:string,body:Readonly<{expectedVersion:number;requestKey:string;items:readonly CatalogDraftItem[]}>){
  const items=[...body.items].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const bytes=new TextEncoder().encode(JSON.stringify(['traksos-sto-catalog-command-v1',centerId,body.expectedVersion,body.requestKey,
    items.map(i=>[i.id,i.name,i.unit,i.category,i.grossUnitKopecks,i.tax.kind,
      i.tax.kind==='included'?i.tax.unitTaxKopecks:null,i.active])]));
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
}
function envelope(raw:unknown,scope:CatalogOwnerScope):Envelope{
  ensure(keys(raw,'lookup,scope,version'));const e=raw as Envelope;
  ensure(e.version===1&&keys(e.scope,'actorId,authorityEpoch,centerId,sessionEpoch')&&sameCatalogOwner(e.scope,scope));
  return Object.freeze({version:1,scope:Object.freeze(scopeCopy(scope)),lookup:lookup(e.lookup)});
}
function sealed(raw:unknown):Sealed{
  ensure(keys(raw,'ciphertext,iv,version'));const s=raw as Sealed;
  ensure(s.version===1&&hex(s.iv,24)&&typeof s.ciphertext==='string'&&s.ciphertext.length>=32&&
    s.ciphertext.length<=8192&&s.ciphertext.length%2===0&&hex(s.ciphertext,s.ciphertext.length));
  return Object.freeze({...s});
}
const sameSealed=(a:Sealed,b:Sealed)=>a.version===b.version&&a.iv===b.iv&&a.ciphertext===b.ciphertext;
const aad=(f:StoCatalogRecoveryFence)=>new TextEncoder().encode(JSON.stringify(['traksos-sto-catalog-receipt-v1',f.slot]));
async function seal(e:Envelope,f:StoCatalogRecoveryFence){
  current(f,'write');
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(f),tagLength:128},f.key,
    new TextEncoder().encode(JSON.stringify(envelope(e,f.scope))));
  current(f,'write');return sealed({version:1,iv:toHex(iv),ciphertext:toHex(new Uint8Array(bytes))});
}
async function open(s:Sealed,f:StoCatalogRecoveryFence){
  current(f,'receipt');const v=sealed(s);
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:fromHex(v.iv),additionalData:aad(f),tagLength:128},f.key,fromHex(v.ciphertext));
  current(f,'receipt');return envelope(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),f.scope);
}
function decodeReceipt(raw:unknown,e:Envelope):Receipt{
  const a=raw as Receipt;
  if(keys(raw,'centerId,kind')&&a.kind==='not_observed'&&a.centerId===e.scope.centerId)return Object.freeze({...a});
  if(keys(raw,'centerId,fingerprint,kind,requestKey,revision')&&a.kind==='observed'&&a.centerId===e.scope.centerId&&
    a.requestKey===e.lookup.requestKey&&a.revision===String(e.lookup.expectedVersion+1)&&hex(a.fingerprint,64))
    return Object.freeze({...a});
  throw Error('catalog receipt invalid');
}
export class StoServiceCatalogRecovery{
  constructor(private store:StoCatalogRecoveryStorage){}
  /** Only initial dispatch. Existing slot, unknown commit, expiry or lost
   * authority blocks before network. A durable reservation may remain even
   * if no network call was made; this is deliberately conservative. */
  async dispatch<T>(input:StoCatalogRecoveryFence,view:CatalogView,items:readonly CatalogDraftItem[],
    requestKey:string,confirmed:boolean,now:()=>number,send:(body:Readonly<Body>)=>Promise<T>){
    const f=fixedFence(input);current(f,'write');
    const body=makeCatalogReplace(f.scope,view,now(),items,requestKey,confirmed);
    body.items.forEach(i=>{Object.freeze(i.tax);Object.freeze(i);});Object.freeze(body.items);Object.freeze(body);
    const commandDigest=await catalogRecoveryDigest(f.scope.centerId,body);
    current(f,'write');
    const e=envelope({version:1,scope:f.scope,lookup:{expectedVersion:body.expectedVersion,requestKey,commandDigest}},f.scope);
    const candidate=await seal(e,f);
    const actual=sealed(await this.store.reserve(f.slot,candidate));
    current(f,'write');ensure(sameSealed(actual,candidate));
    const latest=await this.store.read(f.slot);
    current(f,'write');ensure(latest&&sameSealed(sealed(latest),candidate)&&isStoQuoteFresh(view.receivedAt,now()));
    return send(body);
  }
  /** No dispatch/retry from recovery. Parent must use live authorized
   * primary receipt transport and a subsequent independent fresh GET. */
  async inspect(input:StoCatalogRecoveryFence,readReceipt:(lookup:Lookup)=>Promise<unknown>,now:()=>number){
    const f=fixedFence(input);current(f,'receipt');
    const raw=await this.store.read(f.slot);current(f,'receipt');
    if(raw===null)return null;
    const record=sealed(raw),e=await open(record,f);
    const receipt=decodeReceipt(await readReceipt(e.lookup),e);
    current(f,'receipt');const receivedAt=now();ensure(Number.isFinite(receivedAt)&&receivedAt>=0);
    const latest=await this.store.read(f.slot);
    current(f,'receipt');ensure(latest&&sameSealed(sealed(latest),record));
    // Keep original key/digest private to the transport. Return minimal status.
    const result=receipt.kind==='observed'?{kind:'observed' as const,version:Number(receipt.revision)}:{kind:'not_observed' as const};
    return Object.freeze({...result,reconcile:async(view:CatalogView,at:number,acceptNewer:boolean)=>{
      current(f,'receipt');
      if(receipt.kind!=='observed'||!sameCatalogOwner(f.scope,view.scope)||view.receivedAt<receivedAt||
        !isStoQuoteFresh(receivedAt,at)||!isStoQuoteFresh(view.receivedAt,at)||
        !Number.isSafeInteger(view.version)||!hex(view.fingerprint,64)||view.version<Number(receipt.revision))return false;
      if(view.version===Number(receipt.revision)){
        if(view.fingerprint!==receipt.fingerprint)return false;
        const actual=await catalogRecoveryDigest(f.scope.centerId,{expectedVersion:e.lookup.expectedVersion,
          requestKey:e.lookup.requestKey,items:catalogDraft(view)});
        current(f,'receipt');if(actual!==e.lookup.commandDigest)return false;
      }else if(acceptNewer!==true)return false;
      // Exact ciphertext CAS is the only cleanup; no silent overwrite.
      const removed=await this.store.removeExact(f.slot,record);current(f,'receipt');return removed;
    }});
  }
}
