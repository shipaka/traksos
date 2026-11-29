import type { Router } from './router.ts';

/** Read-side protection for rows created before route-template logging.
 * Never return any part of the stored path or method directly.
 */
export function diagnosticRouteProjection(router: Pick<Router, 'match'>, method: string, path: string) {
  try {
    const match = router.match(method, path);
    if (match) return { method: match.route.method, path: match.route.template };
  } catch {
    // Old paths can contain malformed URI escapes. Do not expose them.
  }
  return { method: 'UNKNOWN', path: '/unmatched' };
}
