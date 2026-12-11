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
