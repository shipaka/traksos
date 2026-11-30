import type { Router, AuthedCtx } from './router.ts';
import type { FleetReadinessReport } from '../services/fleetReadinessReport.ts';

// Register only when the canonical source and its authorization contract
// are verified. No automatic registration or new write capability.
export function registerFleetReadinessRoutes(router: Router, report: FleetReadinessReport) {
  router.get('/api/fleet/technical-readiness', ['client'], (ctx: AuthedCtx) => {
    const numberParam = (key: string) => {
      const values = ctx.query.getAll(key);
      return values.length === 1 && /^\d{1,16}$/.test(values[0]) ? Number(values[0]) : NaN;
    };
    return report.read(ctx.user, { fromMs: numberParam('fromMs'), toMs: numberParam('toMs') });
  });
}
