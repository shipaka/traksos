export type WorkResultExtra={name:string;amount:number|null};
// Never silently omit a user-entered expense from the submitted work result.
export function validateWorkResultDraft(extras:readonly WorkResultExtra[],result:string,note:string){
  return {
    invalidExtras:extras.some(x=>x.name.trim().length<2||x.amount===null||!Number.isSafeInteger(x.amount)||x.amount<=0),
    invalidNote:['cause_found','not_found'].includes(result)&&note.trim().length<10,
  };
}

export type WorkResultFields={extras:WorkResultExtra[];result:string;note:string};
export type WorkDraftStage='working'|'awaiting_confirmation';
export type ScopedWorkDraft=WorkResultFields&{stage:WorkDraftStage;version?:string};
type WorkSnapshot={id?:string;you?:string;service?:string;status?:string;unilateralClosure?:{status?:string}|null};
// Session and order identity are already isolated by OrderForSession's key.
export function workDraftStage(snapshot:WorkSnapshot|null|undefined,orderId:string):WorkDraftStage|null{
  if(!snapshot||snapshot.id!==orderId||snapshot.you!=='performer'||snapshot.service==='consult'||['pending_client','disputed'].includes(snapshot.unilateralClosure?.status??''))return null;
  return snapshot.status==='working'||snapshot.status==='awaiting_confirmation'?snapshot.status:null;
}
export function visibleWorkDraft(draft:ScopedWorkDraft|null,stage:WorkDraftStage|null):ScopedWorkDraft|null{
  return draft&&stage&&draft.stage===stage?draft:null;
}

/** A matching authorized read confirms current content, not a unique write receipt. */
export function workResultMatches(snapshot:unknown,orderId:string,expected:WorkResultFields):boolean{
  if(!snapshot||typeof snapshot!=='object')return false;
  const d=snapshot as WorkSnapshot&{result?:unknown;resultNote?:unknown;bill?:{extras?:unknown}};
  if(d.id!==orderId||d.you!=='performer'||d.service==='consult'||!['awaiting_confirmation','completed'].includes(d.status??'')||d.result!==expected.result)return false;
  if((d.resultNote??'')!==expected.note)return false;
  const rows=d.bill?.extras;
  if(!Array.isArray(rows)||rows.length!==expected.extras.length)return false;
  return rows.every((x,i)=>x&&typeof x==='object'&&x.name===expected.extras[i].name&&x.amount===expected.extras[i].amount);
}

// Same-tab recovery only. No raw bearer, order ID, note, expense names or
// amounts are stored. The bearer is part of the digest input, not its output.
export type WorkRecovery={nonce:string;digest:string};
type RecoveryStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
const hex64=/^[a-f0-9]{64}$/;
const noncePattern=/^[a-f0-9]{32}$/;
async function workDigest(value:string):Promise<string>{
  const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function workRecoveryKey(session:string,userId:string,orderId:string){
  return 'traksos.workPending.v1:'+await workDigest(JSON.stringify([session,userId,orderId]));
}
export function parseWorkRecovery(raw:string|null):WorkRecovery|null{
  if(raw===null)return null;
  const data=JSON.parse(raw);
  if(!data||typeof data.nonce!=='string'||!noncePattern.test(data.nonce)||typeof data.digest!=='string'||!hex64.test(data.digest))throw new Error('Invalid work recovery marker');
  return {nonce:data.nonce,digest:data.digest};
}
export function readWorkRecovery(storage:RecoveryStorage,key:string){return parseWorkRecovery(storage.getItem(key));}
export function writeWorkRecovery(storage:RecoveryStorage,key:string,marker:WorkRecovery){
  if(readWorkRecovery(storage,key))throw new Error('Unresolved work result');
  storage.setItem(key,JSON.stringify(marker));
}
export function clearWorkRecovery(storage:RecoveryStorage,key:string,marker:WorkRecovery){
  const saved=readWorkRecovery(storage,key);
  if(!saved||saved.nonce!==marker.nonce||saved.digest!==marker.digest)throw new Error('Work recovery marker changed');
  storage.removeItem(key);
}
function workResultDigest(session:string,nonce:string,fields:WorkResultFields){
  return workDigest(JSON.stringify([session,nonce,fields.result,fields.note,fields.extras.map(x=>[x.name,x.amount])]));
}
export async function makeWorkRecovery(session:string,fields:WorkResultFields):Promise<WorkRecovery>{
  const nonce=Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  return {nonce,digest:await workResultDigest(session,nonce,fields)};
}
export async function matchesWorkRecovery(snapshot:unknown,orderId:string,session:string,marker:WorkRecovery){
  if(!snapshot||typeof snapshot!=='object')return false;
  const d=snapshot as WorkSnapshot&{result?:unknown;resultNote?:unknown;bill?:{extras?:unknown}};
  const rows=d.bill?.extras;
  if(typeof d.result!=='string'||(d.resultNote!=null&&typeof d.resultNote!=='string')||!Array.isArray(rows)||!rows.every(x=>x&&typeof x.name==='string'&&Number.isSafeInteger(x.amount)&&x.amount>0))return false;
  const fields:WorkResultFields={result:d.result,note:(d.resultNote??'') as string,extras:rows.map(x=>({name:x.name,amount:x.amount}))};
  if(!workResultMatches(d,orderId,fields))return false;
  return await workResultDigest(session,marker.nonce,fields)===marker.digest;
}

/** The version is supplied by the exact authorized server snapshot. */
export function workDraftVersion(snapshot:unknown,orderId:string):string|null{
  if(!snapshot||typeof snapshot!=='object')return null;
  const d=snapshot as WorkSnapshot&{amountVersion?:unknown};
  const stage=workDraftStage(d,orderId);
  return stage&&typeof d.amountVersion==='string'&&/^(working|awaiting_confirmation):[0-9]{1,10}$/.test(d.amountVersion)&&d.amountVersion.startsWith(stage+':')?d.amountVersion:null;
}
export function visibleVersionedWorkDraft(draft:ScopedWorkDraft|null,stage:WorkDraftStage|null,version:string|null):ScopedWorkDraft|null{
  return version&&draft?.version===version?visibleWorkDraft(draft,stage):null;
}

/** A content match is not a receipt. Only the exact scoped server receipt
 * can authorize clearing a versioned recovery marker. */
export function workReceiptMatches(snapshot:unknown,orderId:string,requestKey:string):boolean{
  if(!snapshot||typeof snapshot!=='object')return false;
  const r=snapshot as {orderId?:unknown;requestKey?:unknown;received?:unknown};
  return r.orderId===orderId&&r.requestKey===requestKey&&r.received===true;
}
