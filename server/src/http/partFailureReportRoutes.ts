import { z } from 'zod';
import { parse, type Router, type AuthedCtx } from './router.ts';
import type { PartFailurePolicyReport, FailureCatalogAuthority } from '../services/partFailurePolicyReport.ts';

const request = z.object({
  scopeId: z.string().min(1).max(160),
  reportId: z.string().min(1).max(160),
}).strict();

/** Explicit opt-in; no live dependency or route registered by default. */
export function registerPartFailureReportRoutes(
  router: Router,
  options?: { enabled: boolean; service: PartFailurePolicyReport; discovery?: FailureCatalogAuthority },
) {
  if (options?.enabled !== true) return;
  if (!options.service) throw new Error('missing_failure_report_service');
  const service = options.service;
  const discovery=options.discovery;
  if(discovery)router.get('/api/fleet/parts/failure-reports', ['client'], async (ctx:AuthedCtx)=>{
    const entries=[...ctx.query.entries()];
    const {scopeId}=parse(z.object({scopeId:z.string().min(1).max(160)}).strict(),
      entries.length===1&&entries[0][0]==='scopeId'?{scopeId:entries[0][1]}:{});
    return service.discover(ctx.user,scopeId,discovery);
  });
  router.post('/api/fleet/parts/failure-report', ['client'], async (ctx: AuthedCtx) => {
    const {scopeId, reportId} = parse(request, ctx.body);
    return {scopeId,...await service.read(ctx.user, scopeId, reportId)};
  });
}
