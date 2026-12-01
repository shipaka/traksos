// Isolated candidate for web/Android WebView. No automatic dispatch or
// plaintext fallback. Parent supplies authenticated lifecycle and durable store.
export type LeaseRecoveryIntent={request_id:string;intent_id:string;expected_revision:number};
export type LeaseRecoveryContext={actorId:string;sessionEpoch:string;authorityEpoch:string;slot:string};
export type LeaseRecoveryFence={context:LeaseRecoveryContext;key:CryptoKey;isCurrent:()=>boolean};
export type LeaseRecoverySealed={version:1;iv:string;ciphertext:string};
type Envelope={version:1;context:LeaseRecoveryContext;intent:LeaseRecoveryIntent};
export interface LeaseRecoveryStore {
  // Durable atomic insert-if-empty in a live, nonrevoked trusted slot.
  // Return true ONLY to the winner after commit; never overwrite. All methods
  // reject on unavailable storage, unknown commit, corruption or revocation.
  reserve(slot:string,sealed:LeaseRecoverySealed):Promise<boolean>;
  read(slot:string):Promise<LeaseRecoverySealed|null>;
  removeExact(slot:string,sealed:LeaseRecoverySealed):Promise<boolean>;
}
export interface LeaseRecoveryTransport {
  // Use existing authenticated api() with exact parent session fencing.
  append(intent:Readonly<LeaseRecoveryIntent>):Promise<unknown>;
  receipt(intent:Readonly<LeaseRecoveryIntent>):Promise<unknown>;
  // Independent fresh current summary matching the committed exact operation.
  reconcile(intent:Readonly<LeaseRecoveryIntent>,revision:number):Promise<boolean>;
}
export type LeaseRecoveryResult={status:'confirmed';revision:number}|{status:'unresolved'|'blocked'|'empty'};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const exact=(v:unknown,keys:string)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys;
const hex=(v:Uint8Array)=>Array.from(v,x=>x.toString(16).padStart(2,'0')).join('');
const bytes=(v:string)=>Uint8Array.from(v.match(/../g)??[],x=>parseInt(x,16));
function fail():never{throw Error('lease recovery unavailable');}
export function decodeLeaseRecoveryIntent(raw:unknown):LeaseRecoveryIntent{
  if(!exact(raw,'expected_revision,intent_id,request_id'))fail();
  const i=raw as LeaseRecoveryIntent;
  if(!uuid(i.request_id)||!uuid(i.intent_id)||!Number.isInteger(i.expected_revision)||
    i.expected_revision<0||i.expected_revision>=2147483647)fail();
  return {request_id:i.request_id,intent_id:i.intent_id,expected_revision:i.expected_revision};
}
function context(raw:unknown):LeaseRecoveryContext{
  if(!exact(raw,'actorId,authorityEpoch,sessionEpoch,slot'))fail();
  const c=raw as LeaseRecoveryContext;
  if(!uuid(c.actorId)||!id(c.authorityEpoch)||!id(c.sessionEpoch)||!id(c.slot)||c.slot.length<16)fail();
  return {actorId:c.actorId,sessionEpoch:c.sessionEpoch,authorityEpoch:c.authorityEpoch,slot:c.slot};
}
function current(f:LeaseRecoveryFence,expected:LeaseRecoveryContext){
  if(JSON.stringify(context(f.context))!==JSON.stringify(expected)||f.isCurrent()!==true||
    !f.key||f.key.type!=='secret'||f.key.extractable||f.key.algorithm.name!=='AES-GCM'||
    (f.key.algorithm as AesKeyAlgorithm).length!==256||
    !f.key.usages.includes('encrypt')||!f.key.usages.includes('decrypt'))fail();
}
const aad=(c:LeaseRecoveryContext)=>new TextEncoder().encode(JSON.stringify(['traksos-lease-receipt-v1',c]));
function sealed(raw:unknown):LeaseRecoverySealed{
  if(!exact(raw,'ciphertext,iv,version'))fail();
  const s=raw as LeaseRecoverySealed;
  if(s.version!==1||typeof s.iv!=='string'||!/^[0-9a-f]{24}$/.test(s.iv)||
    typeof s.ciphertext!=='string'||s.ciphertext.length<32||s.ciphertext.length>8192||
    s.ciphertext.length%2!==0||!/^[0-9a-f]+$/.test(s.ciphertext))fail();
  return {version:1,iv:s.iv,ciphertext:s.ciphertext};
}
async function seal(i:LeaseRecoveryIntent,f:LeaseRecoveryFence,c:LeaseRecoveryContext){
  current(f,c);
  const e:Envelope={version:1,context:c,intent:i},iv=crypto.getRandomValues(new Uint8Array(12));
  const result=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(c),tagLength:128},
    f.key,new TextEncoder().encode(JSON.stringify(e)));
  current(f,c);
  return sealed({version:1,iv:hex(iv),ciphertext:hex(new Uint8Array(result))});
}
async function open(s:LeaseRecoverySealed,f:LeaseRecoveryFence,c:LeaseRecoveryContext){
  current(f,c);
  const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(s.iv),additionalData:aad(c),tagLength:128},
    f.key,bytes(s.ciphertext));
  current(f,c);
  const raw:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(clear));
  if(!exact(raw,'context,intent,version'))fail();
  const e=raw as Envelope;
  if(e.version!==1||JSON.stringify(context(e.context))!==JSON.stringify(c))fail();
  return decodeLeaseRecoveryIntent(e.intent);
}
function decodeAck(raw:unknown,i:LeaseRecoveryIntent,kind:'append'|'receipt'):number|null{
  if(!exact(raw,'request_id,revision,status'))return null;
  const r=raw as {request_id:unknown;revision:unknown;status:unknown};
  if(r.request_id!==i.request_id||r.revision!==i.expected_revision+1||
    (kind==='receipt'?r.status!=='confirmed':r.status!=='saved'&&r.status!=='replayed'))return null;
  return i.expected_revision+1;
}
/** Single parent-owned coordinator. Cross-tab exclusivity depends on the
 * atomic store; even an existing identical reservation never permits send.
 * On restore, only receipt lookup is possible. */
export class FleetLeaseContractRecovery {
  private busy=false;
  constructor(private store:LeaseRecoveryStore,private transport:LeaseRecoveryTransport){}
  private async finish(f:LeaseRecoveryFence,c:LeaseRecoveryContext,s:LeaseRecoverySealed,
    i:LeaseRecoveryIntent,revision:number):Promise<LeaseRecoveryResult>{
    current(f,c);
    if(await this.transport.reconcile(Object.freeze({...i}),revision)!==true)return {status:'unresolved'};
    current(f,c);
    if(await this.store.removeExact(c.slot,s)!==true)return {status:'unresolved'};
    current(f,c);
    return {status:'confirmed',revision};
  }
  async submit(raw:unknown,f:LeaseRecoveryFence):Promise<LeaseRecoveryResult>{
    if(this.busy)return {status:'blocked'};
    this.busy=true;
    let reserved=false;
    try{
      const c=context(f.context),i=Object.freeze(decodeLeaseRecoveryIntent(raw));
      current(f,c);
      const s=await seal(i,f,c);
      // Unknown reserve outcome blocks dispatch and requires recovery.
      if(await this.store.reserve(c.slot,s)!==true)return {status:'blocked'};
      reserved=true;
      current(f,c);
      const response=await this.transport.append(i);
      current(f,c);
      const revision=decodeAck(response,i,'append');
      if(revision===null)return {status:'unresolved'};
      return await this.finish(f,c,s,i,revision);
    }catch{return {status:reserved?'unresolved':'blocked'};}
    finally{this.busy=false;}
  }
  async recover(f:LeaseRecoveryFence):Promise<LeaseRecoveryResult>{
    if(this.busy)return {status:'blocked'};
    this.busy=true;
    try{
      const c=context(f.context);current(f,c);
      const stored=await this.store.read(c.slot);
      current(f,c);
      if(stored===null)return {status:'empty'};
      const s=sealed(stored),i=Object.freeze(await open(s,f,c));
      current(f,c);
      const response=await this.transport.receipt(i);
      current(f,c);
      const revision=decodeAck(response,i,'receipt');
      if(revision===null)return {status:'unresolved'};
      return await this.finish(f,c,s,i,revision);
    }catch{return {status:'blocked'};}
    finally{this.busy=false;}
  }
}
