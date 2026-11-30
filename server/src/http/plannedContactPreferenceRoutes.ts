import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { type Router, type AuthedCtx, forbidden, parse } from './router.ts';
import { sha256 } from '../util.ts';
import { PlannedContactPreferenceService } from '../services/plannedContactPreference.ts';

const body = z.object({
  expectedRevision: z.number().int().min(0).max(2147483647),
  requestId: z.string().regex(/^[A-Za-z0-9._:-]{8,100}$/),
  window: z.object({start:z.string().max(40),end:z.string().max(40),timeZone:z.string().max(100)}).strict().nullable(),
}).strict();
function session(c: AuthedCtx) {
  const match = /^Bearer ([^\s]+)$/i.exec(c.req.headers.authorization ?? '');
  if (!match || match[1].length > 4096) throw forbidden('Сессия больше не действует');
  return sha256(match[1]);
}
/** Deliberately unmounted. Enable only with reviewed schema and intent UI.
 * Caller must use the existing authenticated router/handler, never a public router.
 */
export function registerPlannedContactPreferenceRoutes(r: Router, options: {
  db: Db; enabled: boolean; schemaReady: boolean; sandbox: boolean; now?: () => Date;
}) {
  if (options.enabled !== true || options.schemaReady !== true || options.sandbox !== false || options.db.driver !== 'pg') return false;
  const svc = new PlannedContactPreferenceService(options.db, options.now);
  const path = '/api/planned-intents/:id/contact-preference';
  r.get(path,['client','driver'],(c:AuthedCtx)=>svc.read(c.user.id,c.params.id,session(c)));
  r.put(path,['client','driver'],(c:AuthedCtx)=>svc.change(c.user.id,c.params.id,parse(body,c.body),session(c)));
  return true;
}
