// This fence is owned by the mounted, authenticated order view, not persisted.
export type LocalFence=Readonly<{signal:AbortSignal; current:()=>boolean}>;
export function localCurrent(fence:LocalFence):boolean {
  try { return !!fence && !fence.signal.aborted && fence.current()===true; }
  catch { return false; }
}
export function requireLocalCurrent(fence:LocalFence):void {
  if(!localCurrent(fence))throw new Error('Local note context changed');
}
// Abort a pending transaction on explicit lifecycle invalidation. The guard
// must also be checked in each request callback and after transaction commit:
// event delivery alone cannot prove that the account is still current.
export function watchLocalFence(fence:LocalFence,abort:()=>void):()=>void {
  let stopped=false;
  const invalidate=()=>{if(!stopped){stopped=true;abort();}};
  fence.signal.addEventListener('abort',invalidate,{once:true});
  if(!localCurrent(fence))invalidate();
  return ()=>{stopped=true;fence.signal.removeEventListener('abort',invalidate);};
}
