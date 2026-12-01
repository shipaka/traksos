import {type LocalFence,localCurrent,requireLocalCurrent} from './roadConnectivityLocalFence.ts';
import { type ConnectivityNote, type NoteScope, scopeKey, parseNote, sameNote, confirmsNote } from './roadConnectivityNote.ts';
const DB_NAME = 'traksos-road-connectivity';
const STORE = 'pending';
const MAX_PENDING = 64; // device resource bound, not a retention policy
import {type SealedRoadNote,sealRoadNote,openRoadNote} from './roadConnectivityCipher.ts';
import {type RecoverySnapshot,recoverySnapshot,sameRecoverySnapshot,requiresLocalRecovery} from './roadConnectivityRecovery.ts';
import {type RoadLocalSession,localSessionKey,belongsToRoadSession} from './roadConnectivitySession.ts';
import {notifyRoadLocalWake} from './roadConnectivityWake.ts';
import {boundedRoadOperation,ROAD_OPEN_MS,ROAD_TX_MS,ROAD_CRYPTO_MS} from './roadConnectivityDeadline.ts';
import {roadAttemptState,allowsRoadAttempt,type RoadAttemptState} from './roadConnectivityAttempt.ts';
import type {RoadDiscardDecision} from './roadConnectivityDiscard.ts';
const REVOKED='revokedSessions';
export type RoadStorageFence=LocalFence&Readonly<{storageKey:CryptoKey;session:RoadLocalSession}>;
export type RoadLocalRecovery=Readonly<{discard:()=>Promise<boolean>}>;
type Row={key:string;sealed:SealedRoadNote;sessionTag:string;attempt:RoadAttemptState};
type SealedSnapshot=Extract<RecoverySnapshot,{kind:'sealed'}>;
function scopedKey(scope:NoteScope,fence:RoadStorageFence):string{
  requireLocalCurrent(fence);
  localSessionKey(fence.session);
  if(scope.accountId!==fence.session.accountId)throw Error('Local session scope mismatch');
  return scopeKey(scope);
}
function parseRow(raw:unknown,scope:NoteScope,fence:RoadStorageFence):SealedSnapshot|null{
  const snapshot=recoverySnapshot(raw,scope);
  return snapshot?.kind==='sealed'&&(!snapshot.sessionTag||snapshot.sessionTag===fence.session.sessionTag)?snapshot:null;
}
function open(fence?:RoadStorageFence): Promise<IDBDatabase> {
  return boundedRoadOperation('open',ROAD_OPEN_MS,guard=>new Promise<IDBDatabase>((resolve,reject)=>{
    let blocked=false;
    const req=indexedDB.open(DB_NAME,2);
    req.onupgradeneeded=()=>{
      if(!guard.active()||blocked||(fence&&!localCurrent(fence))){
        try{req.transaction?.abort();}catch{/* upgrade already ended */}
        return;
      }
      if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE,{keyPath:'key'});
      if(!req.result.objectStoreNames.contains(REVOKED))req.result.createObjectStore(REVOKED,{keyPath:'key'});
    };
    req.onsuccess=()=>{
      const db=req.result;
      if(!guard.active()||blocked||(fence&&!localCurrent(fence))){
        db.close();reject(Error('Local note context changed'));return;
      }
      db.onversionchange=()=>db.close();
      resolve(db);
    };
    req.onerror=()=>reject(req.error??Error('Local note store unavailable'));
    req.onblocked=()=>{blocked=true;reject(Error('Local note store blocked'));};
  }),fence?.signal);
}
async function transaction<T>(mode:IDBTransactionMode,
  work:(store:IDBObjectStore,result:(value:T)=>void,abort:()=>void,current:()=>boolean,revoked:IDBObjectStore)=>void,
  fence?:RoadStorageFence):Promise<T>{
  if(fence)requireLocalCurrent(fence);
  const db=await open(fence);
  try{
    if(fence)requireLocalCurrent(fence);
    const result=await boundedRoadOperation<T>(mode==='readonly'?'read':'write',ROAD_TX_MS,guard=>new Promise<T>((resolve,reject)=>{
      const tx=db.transaction([STORE,REVOKED],mode);
      let value:T,hasValue=false;
      const current=()=>guard.active()&&(!fence||localCurrent(fence));
      const abort=()=>{try{tx.abort();}catch{/* commit may already have occurred */}};
      guard.onCancel(abort);
      tx.oncomplete=()=>{
        // A committed write may have changed state even if the caller timed out.
        if(mode==='readwrite')notifyRoadLocalWake();
        if(!guard.active())return;
        if(!hasValue){reject(Error('Local note result unavailable'));return;}
        resolve(value);
      };
      tx.onabort=()=>reject(tx.error??Error('Local note operation aborted'));
      // IDB request error normally aborts the transaction; do not resolve
      // merely on an individual request's success or failure.
      tx.onerror=()=>{};
      try{
        const revoked=tx.objectStore(REVOKED);
        const run=()=>{
          if(!current()){abort();return;}
          try{work(tx.objectStore(STORE),next=>{if(current()){value=next;hasValue=true;}else abort();},abort,current,revoked);}
          catch(err){abort();reject(err);}
        };
        if(!fence){run();return;}
        const check=revoked.get(localSessionKey(fence.session));
        check.onsuccess=()=>{if(check.result!==undefined||!current()){abort();return;}run();};
      }catch(err){abort();reject(err);}
    }),fence?.signal);
    if(fence)requireLocalCurrent(fence);
    return result;
  }finally{db.close();}
}
function cryptoBound<T>(fence:RoadStorageFence,work:()=>Promise<T>):Promise<T>{
  requireLocalCurrent(fence);
  return boundedRoadOperation('crypto',ROAD_CRYPTO_MS,()=>work(),fence.signal);
}
/** Fresh durable check, also used after asynchronous crypto and before send.
 * A later revocation can still race with a network request; server ACL is mandatory. */
export async function assertRoadLocalSession(scope:NoteScope,fence:RoadStorageFence):Promise<void>{
  scopedKey(scope,fence);
  await transaction<void>('readonly',(_store,result)=>result(undefined),fence);
}
async function readSealed(scope:NoteScope,fence:RoadStorageFence):Promise<SealedSnapshot|null>{
  const key=scopedKey(scope,fence);
  return transaction<SealedSnapshot|null>('readonly',(store,result,abort,current)=>{
    const req=store.get(key);
    req.onsuccess=()=>{
      if(!current()){abort();return;}
      if(req.result===undefined){result(null);return;}
      const sealed=parseRow(req.result,scope,fence);
      // Legacy plaintext or corrupted rows are NOT silently deleted or replaced.
      if(!sealed){abort();return;}
      result(sealed);
    };
  },fence);
}
export type RoadPendingState=Readonly<{note:ConnectivityNote;attempt:RoadAttemptState}>;
export async function readPendingState(scope:NoteScope,fence:RoadStorageFence):Promise<RoadPendingState|null>{
  const sealed=await readSealed(scope,fence);
  requireLocalCurrent(fence);
  if(!sealed)return null;
  const note=await cryptoBound(fence,()=>openRoadNote(sealed.sealed,scope,fence.storageKey));
  await assertRoadLocalSession(scope,fence);
  return {note,attempt:roadAttemptState(sealed.attempt)};
}
export async function readPending(scope:NoteScope,fence:RoadStorageFence):Promise<ConnectivityNote|null>{
  return (await readPendingState(scope,fence))?.note??null;
}
/** Single unresolved note. Encrypt outside IDB transaction; the transaction
 * atomically chooses existing ciphertext or inserts a new immutable row. */
export async function savePending(scope:NoteScope,note:ConnectivityNote,
  fence:RoadStorageFence):Promise<ConnectivityNote>{
  const clean=parseNote(note,scope);
  if(!clean||!localCurrent(fence))throw Error('Invalid local note or session');
  const key=scopedKey(scope,fence);
  const candidate=await cryptoBound(fence,()=>sealRoadNote(clean,scope,fence.storageKey));
  requireLocalCurrent(fence);
  const selected=await transaction<SealedSnapshot>('readwrite',(store,result,abort,current)=>{
    const req=store.get(key);
    req.onsuccess=()=>{
      if(!current()){abort();return;}
      if(req.result!==undefined){
        const previous=parseRow(req.result,scope,fence);
        if(!previous){abort();return;}
        result(previous);return;
      }
      const count=store.count();
      count.onsuccess=()=>{
        if(!current()||count.result>=MAX_PENDING){abort();return;}
        store.add({key,sealed:candidate,sessionTag:fence.session.sessionTag,attempt:'fresh'} satisfies Row);
        result({kind:'sealed',key,sealed:candidate,sessionTag:fence.session.sessionTag,attempt:'fresh'});
      };
    };
  },fence);
  requireLocalCurrent(fence);
  const stored=await cryptoBound(fence,()=>openRoadNote(selected.sealed,scope,fence.storageKey));
  await assertRoadLocalSession(scope,fence);
  if(!sameNote(stored,clean))throw Error('Different unresolved note already exists');
  return stored;
}
/** Persist possible transmission before entering a potentially writing
 * network sequence. A failed or unconfirmed transaction authorizes no POST.
 * Conservative false positives are intentional if no POST ultimately starts. */
export async function markRoadAttempt(scope:NoteScope,note:ConnectivityNote,
  fence:RoadStorageFence,automatic:boolean):Promise<boolean>{
  const key=scopedKey(scope,fence);
  const clean=parseNote(note,scope);
  if(!clean)throw Error('Invalid local note');
  const snapshot=await readSealed(scope,fence);
  if(!snapshot||!allowsRoadAttempt(snapshot.attempt,automatic))return false;
  const stored=await cryptoBound(fence,()=>openRoadNote(snapshot.sealed,scope,fence.storageKey));
  requireLocalCurrent(fence);
  if(!sameNote(stored,clean))return false;
  return transaction<boolean>('readwrite',(store,result,abort,current)=>{
    const req=store.get(key);
    req.onsuccess=()=>{
      if(!current()){abort();return;}
      const latest=parseRow(req.result,scope,fence);
      if(!latest||!sameRecoverySnapshot(latest,snapshot)||!allowsRoadAttempt(latest.attempt,automatic)){
        result(false);return;
      }
      store.put({key,sealed:latest.sealed,sessionTag:fence.session.sessionTag,attempt:'uncertain'} satisfies Row);
      result(true);
    };
  },fence);
}
/** Read/decrypt then compare exact ciphertext in a fresh write transaction.
 * Caller must first verify the authenticated server acknowledgement. */
export async function clearConfirmed(scope:NoteScope,note:ConnectivityNote,
  fence:RoadStorageFence):Promise<boolean>{
  const key=scopedKey(scope,fence);
  const clean=parseNote(note,scope);
  if(!clean)throw Error('Invalid local note');
  const sealed=await readSealed(scope,fence);
  requireLocalCurrent(fence);
  if(!sealed)return false;
  const stored=await cryptoBound(fence,()=>openRoadNote(sealed.sealed,scope,fence.storageKey));
  requireLocalCurrent(fence);
  if(!sameNote(stored,clean))return false;
  return transaction<boolean>('readwrite',(store,result,abort,current)=>{
    const req=store.get(key);
    req.onsuccess=()=>{
      if(!current()){abort();return;}
      if(req.result===undefined){result(false);return;}
      const latest=parseRow(req.result,scope,fence);
      if(!latest){abort();return;}
      if(!sameRecoverySnapshot(latest,sealed)){result(false);return;}
      store.delete(key);result(true);
    };
  },fence);
}
export type RoadDiscardResult='discarded'|'confirmed'|'changed'|'blocked';
/** Caller obtains informed consent before invoking. The exact readable row
 * is captured BEFORE the read-only server check and compared again at commit.
 * Neither absence of a receipt nor local deletion proves non-delivery. */
export async function discardUnavailablePending(scope:NoteScope,note:ConnectivityNote,
  fence:RoadStorageFence,inspect:()=>Promise<RoadDiscardDecision>):Promise<RoadDiscardResult>{
  const fixedScope={accountId:scope.accountId,orderId:scope.orderId};
  const key=scopedKey(fixedScope,fence);
  const clean=parseNote(note,fixedScope);
  if(!clean)throw Error('Invalid local note');
  const snapshot=await readSealed(fixedScope,fence);
  if(!snapshot)return 'changed';
  const stored=await cryptoBound(fence,()=>openRoadNote(snapshot.sealed,fixedScope,fence.storageKey));
  requireLocalCurrent(fence);
  if(!sameNote(stored,clean))return 'changed';
  await assertRoadLocalSession(fixedScope,fence);
  const decision=await inspect();
  requireLocalCurrent(fence);
  if(decision.kind==='blocked')return 'blocked';
  const confirmed=decision.kind==='recorded'&&confirmsNote(decision.receipt,clean);
  const eligible=decision.kind==='eligible'&&(decision.reason==='expired'||decision.reason==='disabled');
  if(!confirmed&&!eligible)throw Error('Invalid local discard decision');
  const removed=await transaction<boolean>('readwrite',(store,result,abort,current)=>{
    const req=store.get(key);
    req.onsuccess=()=>{
      if(!current()){abort();return;}
      if(req.result===undefined){result(false);return;}
      const latest=parseRow(req.result,fixedScope,fence);
      if(!latest||!sameRecoverySnapshot(latest,snapshot)){result(false);return;}
      store.delete(key);result(true);
    };
  },fence);
  return confirmed?'confirmed':removed?'discarded':'changed';
}
/** Prepare a single-use, session-bound recovery action. No row or plaintext
 * leaves this module. Caller must obtain explicit, informed user confirmation
 * before invoking discard. Do not equate this local action with a server ACK. */
export async function prepareLocalRecovery(scope:NoteScope,fence:RoadStorageFence):Promise<RoadLocalRecovery|null>{
  requireLocalCurrent(fence);
  const fixedScope={accountId:scope.accountId,orderId:scope.orderId};
  const key=scopedKey(fixedScope,fence);
  const snapshot=await transaction<RecoverySnapshot|null>('readonly',(store,result,abort,current)=>{
    const req=store.get(key);
    req.onsuccess=()=>{
      if(!current()){abort();return;}
      result(recoverySnapshot(req.result,fixedScope));
    };
  },fence);
  requireLocalCurrent(fence);
  if(!snapshot)return null;
  const needsRecovery=await cryptoBound(fence,()=>requiresLocalRecovery(snapshot,fixedScope,fence.storageKey));
  requireLocalCurrent(fence);
  if(!needsRecovery)return null;
  let used=false;
  return {discard:async()=>{
    requireLocalCurrent(fence);
    if(used)throw Error('Recovery action already used');
    used=true;
    return transaction<boolean>('readwrite',(store,result,abort,current)=>{
      const req=store.get(key);
      req.onsuccess=()=>{
        if(!current()){abort();return;}
        const latest=recoverySnapshot(req.result,fixedScope);
        if(!latest||!sameRecoverySnapshot(latest,snapshot)){result(false);return;}
        store.delete(key);result(true);
      };
    },fence);
  }};
}
/** Trusted session owner invokes ONLY after confirmed end of this exact
 * authenticated session and user-facing disclosure of local loss. Both marker
 * and matching rows are changed in one transaction. Other sessions are untouched.
 * This is a local barrier, not a server revocation or a receipt. */
export async function revokeRoadLocalSession(session:RoadLocalSession):Promise<number>{
  const fixed={accountId:session.accountId,sessionTag:session.sessionTag};
  const key=localSessionKey(fixed);
  const removedCount=await transaction<number>('readwrite',(store,result,_abort,_current,revoked)=>{
    revoked.put({key});
    let removed=0;
    const cursor=store.openCursor();
    cursor.onsuccess=()=>{
      if(!_current()){_abort();return;}
      const c=cursor.result;
      if(!c){result(removed);return;}
      if(belongsToRoadSession(c.value,c.primaryKey,fixed)){c.delete();removed++;}
      c.continue();
    };
  });
  return removedCount;
}
