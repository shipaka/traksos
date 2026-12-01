import {type LocalFence,localCurrent,requireLocalCurrent,watchLocalFence} from './roadConnectivityLocalFence.ts';
import { type ConnectivityNote, type NoteScope, scopeKey, parseNote, sameNote } from './roadConnectivityNote.ts';
const DB_NAME = 'traksos-road-connectivity';
const STORE = 'pending';
const MAX_PENDING = 64; // device resource bound, not a retention policy
type Row = { key: string; note: ConnectivityNote };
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
export async function readPending(scope: NoteScope,fence:LocalFence): Promise<ConnectivityNote | null> {
  requireLocalCurrent(fence);
  const key = scopeKey(scope);
  return transaction('readonly', (store, result, abort, current) => {
    const req = store.get(key);
    req.onsuccess = () => {
      if(!current()){abort();return;}
      if (req.result === undefined) { result(null); return; }
      const note = parseNote(req.result.note, scope);
      if (!note) { abort(); return; }
      result(note);
    };
  },fence);
}
/** A single unresolved note per order and account. Never overwrite an uncertain
 * send or let concurrent tabs create different IDs for the same pending note. */
export async function savePending(scope: NoteScope, note: ConnectivityNote,
  fence:LocalFence): Promise<ConnectivityNote> {
  const key = scopeKey(scope);
  const clean = parseNote(note, scope);
  if (!clean || !localCurrent(fence)) throw new Error('Invalid local note or session');
  return transaction('readwrite', (store, result, abort, current) => {
    const req = store.get(key);
    req.onsuccess = () => {
      if(!current()){abort();return;}
      if (req.result !== undefined) {
        const previous = parseNote(req.result.note, scope);
        if (!previous || !sameNote(previous, clean)) { abort(); return; }
        result(previous); return;
      }
      const count = store.count();
      count.onsuccess = () => {
        if (!current() || count.result >= MAX_PENDING) { abort(); return; }
        store.add({ key, note: clean } satisfies Row);
        result(clean);
      };
    };
  },fence);
}
/** CAS removal: a late response from another tab cannot erase a newer note.
 * Caller must first verify the authenticated server acknowledgement. */
export async function clearConfirmed(scope: NoteScope, note: ConnectivityNote,fence:LocalFence): Promise<boolean> {
  requireLocalCurrent(fence);
  const key = scopeKey(scope);
  if (!parseNote(note, scope)) throw new Error('Invalid local note');
  return transaction('readwrite', (store, result, abort, current) => {
    const req = store.get(key);
    req.onsuccess = () => {
      if(!current()){abort();return;}
      if (req.result === undefined) { result(false); return; }
      const stored = parseNote(req.result.note, scope);
      if (!stored) { abort(); return; }
      if (!sameNote(stored, note)) { result(false); return; }
      store.delete(key); result(true);
    };
  },fence);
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
