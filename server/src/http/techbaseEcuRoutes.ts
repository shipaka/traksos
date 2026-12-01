import { z } from 'zod';
import { bad, forbidden, parse, type Router, type AuthedCtx, type AuthUser } from './router.ts';
import { techBaseAudience } from '../domain/techbase.ts';
import { lookupEcu, normalizeEcuIdentifier, type EcuIndex } from '../domain/techbaseEcuLookup.ts';

const identifier = z.string().max(80).refine(v => normalizeEcuIdentifier(v) !== null);
const query = z.object({ manufacturer: identifier, partNumber: identifier, revision: identifier.optional() }).strict();
export type EcuLookupDeps = {
  /** Must verify current specialist entitlement, suspension and document rights;
   * return fresh roles or null. No token-only or client-supplied authorization. */
  authorize: (user: AuthUser) => Promise<readonly string[] | null>;
  /** Trusted, rights-reviewed catalogue snapshot. Never populate from request. */
  loadApprovedIndex: () => Promise<EcuIndex>;
  /** Enforce server-side per-account/IP budget; reject unavailable limiter. */
  admitSearch: (user: AuthUser, ip: string) => Promise<boolean>;
  /** Current document-level rights and revocation, never client-supplied. */
  allowedDocumentIds: (user: AuthUser, ids: readonly string[]) => Promise<readonly string[]>;
};

export async function ecuLookupAvailable(deps: EcuLookupDeps, user: AuthUser): Promise<boolean> {
  try {
    const roles = await deps.authorize(user);
    return !!roles && techBaseAudience(roles).includes('master');
  } catch { return false; }
}

/** Optional registrar; composition must supply all approved dependencies. */
export function registerTechbaseEcuRoutes(router: Router, deps: EcuLookupDeps) {
  router.post('/api/techbase/ecu-search', true, async (c: AuthedCtx) => {
    const roles = await deps.authorize(c.user);
    if (!roles || !techBaseAudience(roles).includes('master')) throw forbidden();
    const input = parse(query, c.body);
    if (!await deps.admitSearch(c.user, c.ip)) throw forbidden('Поиск временно ограничен');
    let index: EcuIndex;
    try { index = await deps.loadApprovedIndex(); }
    catch { index = { coverage: 'unavailable', references: [] }; }
    if (index.references.length > 10000) throw bad('ecu_index_limit', 'Поиск по номерам временно недоступен');
    const ids = [...new Set(index.references.map(ref => ref.documentId))];
    const permitted = new Set(await deps.allowedDocumentIds(c.user, ids));
    // Suppress inaccessible references BEFORE matching, including ambiguity counts.
    const visibleIndex = { ...index, references: index.references.filter(ref => permitted.has(ref.documentId)) };
    // Revalidate after asynchronous source and rights reads.
    const currentRoles = await deps.authorize(c.user);
    if (!currentRoles || !techBaseAudience(currentRoles).includes('master')) throw forbidden();
    return lookupEcu(input, visibleIndex, currentRoles);
  });
}
