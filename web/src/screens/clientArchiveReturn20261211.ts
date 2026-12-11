// Navigation metadata only: stored on the current browser history entry.
export type ArchiveReturn = { account: string; href: string | null; top: number; y: number };
export const archiveReturnKey = 'traksosArchiveReturn20261211';
export function readArchiveReturn(state: unknown, account: string): ArchiveReturn | null {
  if (!state || typeof state !== 'object') return null;
  const entry = (state as Record<string, unknown>)[archiveReturnKey];
  if (!entry || typeof entry !== 'object') return null;
  const {account: owner, href, top, y} = entry as Partial<ArchiveReturn>;
  if (owner !== account || !account || account === 'guest' || (href !== null && (typeof href !== 'string'
      || !/^#\/(?:order|booking)\/[^/?#]+$/.test(href)))
      || typeof top !== 'number' || !Number.isFinite(top)
      || typeof y !== 'number' || !Number.isFinite(y) || y < 0) return null;
  return {account, href, top, y};
}
export function archiveReturnY(entry: ArchiveReturn, currentY: number, anchorTop: number | null): number {
  return Math.max(0, anchorTop === null ? entry.y : currentY + anchorTop - entry.top);
}

export const archiveEntryKey = 'traksosArchiveEntry20261211';
const archiveSessionKey = 'traksosArchiveScroll20261211';
const archiveToken = /^[a-f0-9-]{36}$/;
type Store = Pick<Storage,'getItem'|'setItem'>;

export function readArchiveEntry(state: unknown): string | null {
  if (!state || typeof state !== 'object') return null;
  const token=(state as Record<string,unknown>)[archiveEntryKey];
  return typeof token==='string'&&archiveToken.test(token)?token:null;
}

function readPositions(store:Store): Record<string,unknown> {
  const raw:unknown=JSON.parse(store.getItem(archiveSessionKey)??'{}');
  return raw&&typeof raw==='object'&&!Array.isArray(raw)?raw as Record<string,unknown>:{};
}

// A short-lived tab cache; no order contents or authentication material.
export function readArchiveTabReturn(store:Store, token:string, account:string): ArchiveReturn|null {
  if(!archiveToken.test(token))return null;
  try{return readArchiveReturn({[archiveReturnKey]:readPositions(store)[token]},account);}
  catch{return null;}
}
export function writeArchiveTabReturn(store:Store, token:string, position:ArchiveReturn) {
  if(!archiveToken.test(token)||!readArchiveReturn({[archiveReturnKey]:position},position.account))return;
  try {
    const entries=Object.entries(readPositions(store)).filter(([key])=>archiveToken.test(key)&&key!==token).slice(-11);
    store.setItem(archiveSessionKey,JSON.stringify(Object.fromEntries([...entries,[token,position]])));
  } catch {/* Leave the history-entry fallback alone. */}
}
