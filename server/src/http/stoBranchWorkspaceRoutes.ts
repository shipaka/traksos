import { bad, type AuthedCtx, type Router } from './router.ts';
import type { StoBranchWorkspace } from '../services/stoBranchWorkspace.ts';

// Independent default-off registrar. Do not mount before the real #345
// authority and historical legal-period mapping are verified.
export function registerStoBranchWorkspaceRoutes(router: Router, workspace: StoBranchWorkspace, enabled = false) {
  if (enabled !== true) return;
  router.get('/api/service/branch-workspace', true, (ctx: AuthedCtx) => {
    const orgs = ctx.query.getAll('organizationId');
    const centers = ctx.query.getAll('centerId');
    if (orgs.length !== 1 || centers.length > 1 ||
        [...ctx.query.keys()].some(key => key !== 'organizationId' && key !== 'centerId'))
      throw bad('validation', 'Укажите одну организацию и не более одного филиала');
    return workspace.read(ctx.user.id, orgs[0]!, centers[0]);
  });
}
