import { z } from 'zod';
import { parse, type Router, type AuthedCtx } from './router.ts';
import type { PartFailurePolicyReport } from '../services/partFailurePolicyReport.ts';

const request = z.object({
  scopeId: z.string().min(1).max(160),
  reportId: z.string().min(1).max(160),
}).strict();

/** Explicit opt-in; no live dependency or route registered by default. */
export function registerPartFailureReportRoutes(
  router: Router,
  options?: { enabled: boolean; service: PartFailurePolicyReport },
) {
  if (options?.enabled !== true) return;
  if (!options.service) throw new Error('missing_failure_report_service');
  const service = options.service;
  router.post('/api/fleet/parts/failure-report', ['client'], async (ctx: AuthedCtx) => {
    const {scopeId, reportId} = parse(request, ctx.body);
    return service.read(ctx.user, scopeId, reportId);
  });
}
