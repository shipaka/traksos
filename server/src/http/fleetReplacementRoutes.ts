import type { Db } from '../db/index.ts';
import { bad, forbidden, type Ctx, type Router } from './router.ts';
import { FleetReplacementReport } from '../services/fleetReplacementReport.ts';

import { fleetCostCapability } from '../services/fleetCostCapability.ts';
import { withFleetReplacementSession } from '../services/fleetReplacementSession.ts';

export const FLEET_REPLACEMENT_CAPABILITY_PATH = '/api/fleet/replacement-scenario/capability';
export const FLEET_REPLACEMENT_REPORT_PATH = '/api/fleet/replacement-scenario';

// Explicit server opt-in; this registrar has no payment, storage or purchase
// side effects. Keep private request data out of the URL.
export function registerFleetReplacementRoutes(r: Router, db: Db, options: { enabled?: boolean } = {}) {
  if (options.enabled !== true || db.driver !== 'pg') return false;
  r.get(FLEET_REPLACEMENT_CAPABILITY_PATH, true, (c: Ctx) => {
    if (c.query.toString() !== '') throw bad('validation', 'Проверьте параметры доступа');
    return withFleetReplacementSession(db,c.user,c.headers.authorization,
      ()=>fleetCostCapability(db,true,c.user));
  });
  const report = new FleetReplacementReport(db);
  r.post(FLEET_REPLACEMENT_REPORT_PATH, true, async (c: Ctx) => {
    if (!c.user) throw forbidden();
    if (c.query.toString() !== '') throw bad('validation', 'Передайте параметры только в теле запроса');
    const actor=c.user;
    return withFleetReplacementSession(db,actor,c.headers.authorization,
      ()=>report.read(actor,c.body),result=>result.vehicleId);
  });
  return true;
}
