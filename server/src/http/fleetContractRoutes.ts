import type { Router, AuthedCtx } from './router.ts';
import type { FleetContractRead } from '../services/fleetContractRead.ts';

// Intentionally unmounted until a canonical documentary/organization source
// is verified. Explicit enablement only; never take evidence from HTTP.
export function registerFleetContractRoutes(router: Router, read: FleetContractRead, enabled: boolean) {
  if (enabled !== true) return;
  router.get('/api/fleet/vehicles/:vehicleId/contract', ['client'],
    (ctx: AuthedCtx) => read.read(ctx.user, ctx.params.vehicleId));
}
