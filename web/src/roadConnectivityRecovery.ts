import {type NoteScope,type ConnectivityNote,parseNote,scopeKey,sameNote} from './roadConnectivityNote.ts';
import {type SealedRoadNote,parseSealedRoadNote,sameSealedRoadNote,openRoadNote} from './roadConnectivityCipher.ts';
export type RecoverySnapshot=Readonly<
  {kind:'sealed';key:string;sealed:SealedRoadNote}|
  {kind:'legacy';key:string;note:ConnectivityNote}>;
/** Only two known row formats. Unknown/corrupt structures cannot be safely
 * compared for removal; leave them blocked for a separate cleanup procedure. */
export function recoverySnapshot(raw:unknown,scope:NoteScope):RecoverySnapshot|null{
  const key=scopeKey(scope);
  if(!raw||typeof raw!=='object')return null;
  const row=raw as Record<string,unknown>;
  if(Object.keys(row).length!==2||row.key!==key)return null;
  const sealed=parseSealedRoadNote(row.sealed);
  if(sealed)return {kind:'sealed',key,sealed};
  const note=parseNote(row.note,scope);
  return note?{kind:'legacy',key,note}:null;
}
export function sameRecoverySnapshot(a:RecoverySnapshot,b:RecoverySnapshot):boolean{
  if(a.key!==b.key)return false;
  if(a.kind==='sealed'&&b.kind==='sealed')return sameSealedRoadNote(a.sealed,b.sealed);
  if(a.kind==='legacy'&&b.kind==='legacy')return sameNote(a.note,b.note);
  return false;
}
/** Legacy notes are deliberately not replayed after session rotation.
 * A readable encrypted pending note must use the normal exact receipt path. */
export async function requiresLocalRecovery(snapshot:RecoverySnapshot,scope:NoteScope,key:CryptoKey):Promise<boolean>{
  if(snapshot.key!==scopeKey(scope))return false;
  if(snapshot.kind==='legacy')return true;
  try {await openRoadNote(snapshot.sealed,scope,key);return false;}
  catch{return true;}
}
