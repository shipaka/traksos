import {validScope} from './roadConnectivityNote.ts';
import {validRoadAttempt} from './roadConnectivityAttempt.ts';
import {parseSealedRoadNote} from './roadConnectivityCipher.ts';
export type RoadLocalSession=Readonly<{accountId:string;sessionTag:string}>;
const enc=new TextEncoder();
const domain='TrakSOS-road-connectivity-local-session-v1';
const accountValid=(id:string)=>validScope({accountId:id,orderId:'00000000-0000-0000-0000-000000000000'});
export function validSessionTag(tag:unknown):tag is string{
  return typeof tag==='string'&&/^[0-9a-f]{64}$/.test(tag);
}
export function localSessionKey(session:RoadLocalSession):string{
  if(!session||!accountValid(session.accountId)||!validSessionTag(session.sessionTag))throw Error('Invalid local session');
  return session.accountId+':'+session.sessionTag;
}
/** Separate derivation domain from the encryption key. Not a bearer or proof
 * of server authority. The parent must derive only for its authenticated account. */
export async function deriveRoadLocalSession(bearer:string,accountId:string):Promise<RoadLocalSession>{
  if(!accountValid(accountId)||typeof bearer!=='string'||bearer.length<32||bearer.length>4096||
      !globalThis.crypto?.subtle)throw Error('Local session protection unavailable');
  const material=await crypto.subtle.importKey('raw',enc.encode(bearer),'HKDF',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt:enc.encode(domain),info:enc.encode(accountId)},material,256);
  const sessionTag=Array.from(new Uint8Array(bits),b=>b.toString(16).padStart(2,'0')).join('');
  return {accountId,sessionTag};
}
/** Cleanup selects tagged rows only. Legacy or malformed rows cannot be
 * attributed to the ending session and are deliberately preserved. */
export function belongsToRoadSession(raw:unknown,key:unknown,session:RoadLocalSession):boolean{
  localSessionKey(session);
  if(typeof key!=='string'||!key.startsWith(session.accountId+':')||!raw||typeof raw!=='object')return false;
  const row=raw as Record<string,unknown>;
  return (Object.keys(row).length===3||Object.keys(row).length===4&&validRoadAttempt(row.attempt))&&row.key===key&&row.sessionTag===session.sessionTag&&!!parseSealedRoadNote(row.sealed)&&
    validScope({accountId:session.accountId,orderId:key.slice(session.accountId.length+1)});
}
