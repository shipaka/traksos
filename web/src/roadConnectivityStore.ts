import {type LocalFence,localCurrent,requireLocalCurrent,watchLocalFence} from './roadConnectivityLocalFence.ts';
import { type ConnectivityNote, type NoteScope, scopeKey, parseNote, sameNote } from './roadConnectivityNote.ts';
const DB_NAME = 'traksos-road-connectivity';
const STORE = 'pending';
const MAX_PENDING = 64; // device resource bound, not a retention policy
import {type SealedRoadNote,parseSealedRoadNote,sameSealedRoadNote,sealRoadNote,openRoadNote} from './roadConnectivityCipher.ts';
import {type RecoverySnapshot,recoverySnapshot,sameRecoverySnapshot,requiresLocalRecovery} from './roadConnectivityRecovery.ts';
export type RoadStorageFence=LocalFence&Readonly<{storageKey:CryptoKey}>;
export type RoadLocalRecovery=Readonly<{discard:()=>Promise<boolean>}>;
type Row={key:string;sealed:SealedRoadNote};
function parseRow(raw:unknown,key:string):SealedRoadNote|null{
  if(!raw||typeof raw!=='object')return null;
  const row=raw as Record<string,unknown>;
  return Object.keys(row).length===2&&row.key===key?parseSealedRoadNote(row.sealed):null;
}
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'key' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Local note store blocked'));
  });
}
async function transaction<T>(mode: IDBTransactionMode,
  work: (store: IDBObjectStore, result: (value: T) => void, abort: () => void, current:()=>boolean) => void,
  fence?:LocalFence): Promise<T> {
  if(fence)requireLocalCurrent(fence);
  const db = await open();
  try {
    if(fence)requireLocalCurrent(fence);
    const result=await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      let value: T;
      const current=()=>!fence||localCurrent(fence);
      const abort=()=>{try{tx.abort();}catch{/* already finished */}};
      const stop=fence?watchLocalFence(fence,abort):()=>{};
      tx.oncomplete = () => {stop();resolve(value);};
      tx.onerror = tx.onabort = () => {stop();reject(tx.error ?? new Error('Local note operation failed'));};
      try { if(!current()){abort();return;} work(tx.objectStore(STORE), next => { value = next; }, abort,current); }
      catch (err) { stop();abort();reject(err); }
    });
    if(fence)requireLocalCurrent(fence);
    return result;
  } finally { db.close(); }
}
async function readSealed(scope:NoteScope,fence:RoadStorageFence):Promise<SealedRoadNote|null>{
  requireLocalCurrent(fence);
  const key=scopeKey(scope);
  return transaction<SealedRoadNote|null>('readonly',(store,result,abort,current)=>{
    const req=store.get(key);
    req.onsuccess=()=>{
      if(!current()){abort();return;}
      if(req.result===undefined){result(null);return;}
      const sealed=parseRow(req.result,key);
      // Legacy plaintext or corrupted rows are NOT silently deleted or replaced.
      if(!sealed){abort();return;}
      result(sealed);
    };
  },fence);
}
export async function readPending(scope:NoteScope,fence:RoadStorageFence):Promise<ConnectivityNote|null>{
  const sealed=await readSealed(scope,fence);
  requireLocalCurrent(fence);
  if(!sealed)return null;
  const note=await openRoadNote(sealed,scope,fence.storageKey);
  requireLocalCurrent(fence);
  return note;
}
/** Single unresolved note. Encrypt outside IDB transaction; the transaction
 * atomically chooses existing ciphertext or inserts a new immutable row. */
export async function savePending(scope:NoteScope,note:ConnectivityNote,
  fence:RoadStorageFence):Promise<ConnectivityNote>{
  const key=scopeKey(scope);
  const clean=parseNote(note,scope);
  if(!clean||!localCurrent(fence))throw Error('Invalid local note or session');
  const candidate=await sealRoadNote(clean,scope,fence.storageKey);
  requireLocalCurrent(fence);
  const selected=await transaction<SealedRoadNote>('readwrite',(store,result,abort,current)=>{
    const req=store.get(key);
    req.onsuccess=()=>{
      if(!current()){abort();return;}
      if(req.result!==undefined){
        const previous=parseRow(req.result,key);
        if(!previous){abort();return;}
        result(previous);return;
      }
      const count=store.count();
      count.onsuccess=()=>{
        if(!current()||count.result>=MAX_PENDING){abort();return;}
        store.add({key,sealed:candidate} satisfies Row);
        result(candidate);
      };
    };
  },fence);
  requireLocalCurrent(fence);
  const stored=await openRoadNote(selected,scope,fence.storageKey);
  requireLocalCurrent(fence);
  if(!sameNote(stored,clean))throw Error('Different unresolved note already exists');
  return stored;
}
/** Read/decrypt then compare exact ciphertext in a fresh write transaction.
 * Caller must first verify the authenticated server acknowledgement. */
export async function clearConfirmed(scope:NoteScope,note:ConnectivityNote,
  fence:RoadStorageFence):Promise<boolean>{
  requireLocalCurrent(fence);
  const key=scopeKey(scope);
  const clean=parseNote(note,scope);
  if(!clean)throw Error('Invalid local note');
  const sealed=await readSealed(scope,fence);
  requireLocalCurrent(fence);
  if(!sealed)return false;
  const stored=await openRoadNote(sealed,scope,fence.storageKey);
  requireLocalCurrent(fence);
  if(!sameNote(stored,clean))return false;
  return transaction<boolean>('readwrite',(store,result,abort,current)=>{
    const req=store.get(key);
    req.onsuccess=()=>{
      if(!current()){abort();return;}
      if(req.result===undefined){result(false);return;}
      const latest=parseRow(req.result,key);
      if(!latest){abort();return;}
      if(!sameSealedRoadNote(latest,sealed)){result(false);return;}
      store.delete(key);result(true);
    };
  },fence);
}
/** Prepare a single-use, session-bound recovery action. No row or plaintext
 * leaves this module. Caller must obtain explicit, informed user confirmation
 * before invoking discard. Do not equate this local action with a server ACK. */
export async function prepareLocalRecovery(scope:NoteScope,fence:RoadStorageFence):Promise<RoadLocalRecovery|null>{
  requireLocalCurrent(fence);
  const fixedScope={accountId:scope.accountId,orderId:scope.orderId};
  const key=scopeKey(fixedScope);
  const snapshot=await transaction<RecoverySnapshot|null>('readonly',(store,result,abort,current)=>{
    const req=store.get(key);
    req.onsuccess=()=>{
      if(!current()){abort();return;}
      result(recoverySnapshot(req.result,fixedScope));
    };
  },fence);
  requireLocalCurrent(fence);
  if(!snapshot)return null;
  const needsRecovery=await requiresLocalRecovery(snapshot,fixedScope,fence.storageKey);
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
/** Required account logout/withdrawal cleanup hook; parent must invoke it.
 * Only matching account keys are removed, without reading note contents. */
export async function purgeAccountNotes(accountId: string): Promise<void> {
  const prefix = scopeKey({accountId, orderId: '00000000-0000-0000-0000-000000000000'}).split(':')[0] + ':';
  return transaction('readwrite', (store, result) => {
    const cursor = store.openKeyCursor();
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c) { result(undefined); return; }
      if (typeof c.primaryKey === 'string' && c.primaryKey.startsWith(prefix)) store.delete(c.primaryKey);
      c.continue();
    };
  });
}
