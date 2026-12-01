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
};

/** Optional registrar; intentionally not mounted by createApp in this stage. */
export function registerTechbaseEcuRoutes(router: Router, deps: EcuLookupDeps) {
  router.post('/api/techbase/ecu-search', true, async (c: AuthedCtx) => {
    const roles = await deps.authorize(c.user);
    if (!roles || !techBaseAudience(roles).includes('master')) throw forbidden();
    const input = parse(query, c.body);
    let index: EcuIndex;
    try { index = await deps.loadApprovedIndex(); }
    catch { index = { coverage: 'unavailable', references: [] }; }
    // Revalidate after an asynchronous source read, before projecting documents.
    const currentRoles = await deps.authorize(c.user);
    if (!currentRoles || !techBaseAudience(currentRoles).includes('master')) throw forbidden();
    if (index.references.length > 10000) throw bad('ecu_index_limit', 'Поиск по номерам временно недоступен');
    return lookupEcu(input, index, currentRoles);
  });
}
