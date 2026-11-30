import type { Router, AuthedCtx } from './router.ts';
import { parse } from './router.ts';
import { AdminBreakEvenService, forecastRequest } from '../services/adminBreakEven.ts';

export function registerAdminBreakEven(r: Router, service: AdminBreakEvenService) {
  // POST transports explicit scenario inputs without URL leakage; it is a
  // calculation only, does not create financial or persisted records.
  r.post('/api/admin/finance/break-even', ['admin'], (c: AuthedCtx) =>
    service.calculate(c.user, parse(forecastRequest,c.body)));
}
