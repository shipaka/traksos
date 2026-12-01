import type { Queryable } from '../db/index.ts';
import type { AuthUser } from '../http/router.ts';
import type { EcuSnapshot } from './techbaseEcuIndex.ts';
import { ecuRowDigest } from './techbaseEcuSourceRights.ts';
/** Trusted transaction-local licence provider. It must check live grants for
 * this actor and exact requested digests, lock revocable grant rows and return
 * only those permitted to be displayed. No network calls or cached decisions. */
export type EcuRowAccess=(q:Queryable,actor:AuthUser,digests:readonly string[])=>Promise<readonly string[]>;
export function restrictEcuSnapshot(snapshot:EcuSnapshot,allowed:readonly string[]):EcuSnapshot{
  const requested=new Set(snapshot.rows.map(ecuRowDigest));
  if(!Array.isArray(allowed)||allowed.length>requested.size||
    allowed.some(d=>typeof d!=='string'||!requested.has(d))||new Set(allowed).size!==allowed.length)
    throw Error('invalid_ecu_licence_scope');
  const permitted=new Set(allowed);
  return {version:1,rows:snapshot.rows.filter(r=>permitted.has(ecuRowDigest(r)))};
}
