// Keep only a previously verified snapshot for the same read scope while a
// newer revision is pending. A settled error replaces data with null; a new
// account/filter/page scope must never inherit the old snapshot.
export function pendingQueueSnapshot<T>(result:{key:string;scope:string;data:T|null}|null,scope:string,key:string):T|null {
  return result&&result.scope===scope&&result.key!==key?result.data:null;
}
