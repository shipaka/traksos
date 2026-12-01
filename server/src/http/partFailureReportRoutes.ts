import { z } from 'zod';
import { forbidden, parse, type Router, type AuthedCtx } from './router.ts';
import type { PartFailurePolicyReport, FailureCatalogAuthority } from '../services/partFailurePolicyReport.ts';

const request = z.object({
  scopeId: z.string().min(1).max(160),
  reportId: z.string().min(1).max(160),
}).strict();

/** Explicit opt-in; no live dependency or route registered by default. */
export function registerPartFailureReportRoutes(
  router: Router,
  options?: { enabled: boolean; service: PartFailurePolicyReport; discovery?: FailureCatalogAuthority;
    verifyRequest?: (ctx:AuthedCtx,scopeId:string)=>Promise<boolean> },
) {
  if (options?.enabled !== true) return;
  if (!options.service) throw new Error('missing_failure_report_service');
  const service = options.service;
  const discovery=options.discovery;
  const verify=options.verifyRequest;
  const check=async(ctx:AuthedCtx,scopeId:string)=>{
    if(verify&&await verify(ctx,scopeId)!==true)throw forbidden();
  };
  if(discovery)router.get('/api/fleet/parts/failure-reports', ['client'], async (ctx:AuthedCtx)=>{
    const entries=[...ctx.query.entries()];
    const {scopeId}=parse(z.object({scopeId:z.string().min(1).max(160)}).strict(),
      entries.length===1&&entries[0][0]==='scopeId'?{scopeId:entries[0][1]}:{});
    await check(ctx,scopeId);
    const result=await service.discover(ctx.user,scopeId,discovery);
    await check(ctx,scopeId);
    return result;
  });
  router.post('/api/fleet/parts/failure-report', ['client'], async (ctx: AuthedCtx) => {
    const {scopeId, reportId} = parse(request, ctx.body);
    await check(ctx,scopeId);
    const result=await service.read(ctx.user,scopeId,reportId);
    await check(ctx,scopeId);
    return {scopeId,...result};
  });
}
