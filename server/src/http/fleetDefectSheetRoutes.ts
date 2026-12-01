import { z } from 'zod';
import { parse, type Router, type AuthedCtx } from './router.ts';
import type { FleetDefectSheetService } from '../services/fleetDefectSheet.ts';

const requestId = z.string().uuid();
const expectedRevision = z.number().int().min(1).max(10000);
const create = z.object({ requestId, observation: z.object({}).passthrough() }).strict();
const revise = create.extend({ expectedRevision });
const confirm = z.object({ requestId, expectedRevision, note: z.string().trim().min(1).max(2000) }).strict();

// Deliberately NOT mounted by createApp. Release requires live organization ACL,
// inspection-photo policy, privacy review and acceptance of the cabinet entry.
export function registerFleetDefectSheetRoutes(r: Router, service: FleetDefectSheetService) {
  const root = '/api/fleet/vehicles/:id/defect-sheets';
  r.get(root, true, (c: AuthedCtx) => service.list(c.user, c.params.id, c.query.get('after') ?? undefined));
  r.get(root + '/:sheetId', true, (c: AuthedCtx) => {
    const before = c.query.get('before');
    return service.history(c.user, c.params.id, c.params.sheetId,
      before === null ? undefined : parse(z.coerce.number().int().min(1).max(10001), before));
  });
  r.post(root, true, (c: AuthedCtx) => {
    const p = parse(create, c.body);
    return service.mutate(c.user, c.params.id, p.requestId, { kind: 'create', observation: p.observation });
  });
  r.put(root + '/:sheetId', true, (c: AuthedCtx) => {
    const p = parse(revise, c.body);
    return service.mutate(c.user, c.params.id, p.requestId,
      { kind: 'revise', sheetId: c.params.sheetId, expectedRevision: p.expectedRevision, observation: p.observation });
  });
  r.post(root + '/:sheetId/confirm', true, (c: AuthedCtx) => {
    const p = parse(confirm, c.body);
    return service.mutate(c.user, c.params.id, p.requestId,
      { kind: 'confirm', sheetId: c.params.sheetId, expectedRevision: p.expectedRevision, note: p.note });
  });
}
