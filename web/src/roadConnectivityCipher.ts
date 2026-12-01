import {type NoteScope,type ConnectivityNote,scopeKey,parseNote} from './roadConnectivityNote.ts';
export type SealedRoadNote=Readonly<{version:2;iv:string;ciphertext:string}>;
const enc=new TextEncoder();
const dec=new TextDecoder('utf-8',{fatal:true});
const domain='TrakSOS-road-connectivity-v2';
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
function unhex(s:string):Uint8Array<ArrayBuffer>{
  const bytes=new Uint8Array(s.length/2);
  for(let i=0;i<bytes.length;i++)bytes[i]=Number.parseInt(s.slice(i*2,i*2+2),16);
  return bytes;
}
function aad(scope:NoteScope){return enc.encode(domain+':'+scopeKey(scope));}
export function parseSealedRoadNote(raw:unknown):SealedRoadNote|null{
  if(!raw||typeof raw!=='object')return null;
  const x=raw as Record<string,unknown>;
  if(Object.keys(x).length!==3||x.version!==2||typeof x.iv!=='string'||
    !/^[0-9a-f]{24}$/.test(x.iv)||typeof x.ciphertext!=='string'||
    x.ciphertext.length<32||x.ciphertext.length>4096||!/^(?:[0-9a-f]{2})+$/.test(x.ciphertext))return null;
  return {version:2,iv:x.iv,ciphertext:x.ciphertext};
}
export function sameSealedRoadNote(a:SealedRoadNote,b:SealedRoadNote):boolean{
  return a.version===b.version&&a.iv===b.iv&&a.ciphertext===b.ciphertext;
}
// Same high-entropy authenticated session may restore its own pending note.
// Never persist the bearer or the derived, nonextractable key.
export async function deriveRoadNoteKey(sessionBearer:string,scope:NoteScope):Promise<CryptoKey>{
  if(typeof sessionBearer!=='string'||sessionBearer.length<32||sessionBearer.length>4096||
      !globalThis.crypto?.subtle)throw Error('Local note encryption unavailable');
  const material=await crypto.subtle.importKey('raw',enc.encode(sessionBearer),'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode(domain),info:aad(scope)},
    material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function sealRoadNote(note:ConnectivityNote,scope:NoteScope,key:CryptoKey):Promise<SealedRoadNote>{
  const clean=parseNote(note,scope);
  if(!clean)throw Error('Invalid local note');
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(scope),tagLength:128},
    key,enc.encode(JSON.stringify(clean)));
  const sealed=parseSealedRoadNote({version:2,iv:hex(iv),ciphertext:hex(new Uint8Array(cipher))});
  if(!sealed)throw Error('Invalid encrypted note');
  return sealed;
}
export async function openRoadNote(raw:unknown,scope:NoteScope,key:CryptoKey):Promise<ConnectivityNote>{
  const sealed=parseSealedRoadNote(raw);
  if(!sealed)throw Error('Unreadable local note');
  try{
    const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(sealed.iv),additionalData:aad(scope),tagLength:128},
      key,unhex(sealed.ciphertext));
    const note=parseNote(JSON.parse(dec.decode(clear)),scope);
    if(!note)throw Error('Invalid local note scope');
    return note;
  }catch{throw Error('Unreadable local note');}
}
