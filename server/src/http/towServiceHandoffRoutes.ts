import { z } from 'zod';
import { bad, conflict, forbidden, parse, type Router, type AuthedCtx } from './router.ts';
import type { TowServiceDisclosure } from '../services/towServiceDisclosure.ts';
import type { TowServiceEta } from '../services/towServiceEta.ts';

const id = z.string().uuid();
const scope = z.object({ booking: id, tow: id }).strict();
const grant = z.object({ decisionId: id, scopeHash: z.string().regex(/^[a-f0-9]{64}$/),
  explicitConsent: z.literal(true) }).strict();

function params(c: AuthedCtx) {
  if (c.query.toString()) throw bad('handoff_unexpected_query','Лишние параметры запроса');
  return parse(scope,c.params);
}

async function mapped<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); }
  catch (e) {
    const code = e instanceof Error ? e.message : '';
    if (['handoff_scope_unavailable','handoff_decision_unavailable','handoff_disclosure_not_granted'].includes(code))
      throw forbidden('Передача данных недоступна');
    if (['handoff_destination_unconfirmed','handoff_scope_changed','handoff_decision_conflict',
      'handoff_active_decision_exists','handoff_eta_request_conflict','handoff_eta_stale_revision',
      'handoff_eta_closed'].includes(code))
      throw conflict(code,'Данные изменились или передача недоступна. Обновите карточку.');
    if (code === 'handoff_invalid_eta') throw bad(code,'Проверьте время прибытия');
    if ((e as {code?: string})?.code === '23505') throw conflict('handoff_request_conflict','Обновите карточку');
    throw e;
  }
}

/** Register only with explicit server opt-in and PostgreSQL. No dispatch or payment routes. */
export function registerTowServiceHandoffRoutes(r: Router, disclosure: TowServiceDisclosure, eta: TowServiceEta) {
  const path='/api/bookings/:booking/tow-handoff/:tow';
  r.get(path+'/consent',['client'], (c: AuthedCtx) => {
    const p=params(c);
    return mapped(()=>disclosure.preview(c.user.id,p.booking,p.tow));
  });
  r.post(path+'/consent',['client'], (c: AuthedCtx) => {
    const p=params(c), b=parse(grant,c.body);
    return mapped(()=>disclosure.grant(c.user.id,p.booking,p.tow,b.decisionId,b.scopeHash,b.explicitConsent));
  });
  r.post('/api/tow-handoff/consent/:id/revoke',['client'], (c: AuthedCtx) => {
    if(c.query.toString()) throw bad('handoff_unexpected_query');
    parse(z.object({}).strict(),c.body);
    const decision=parse(id,c.params.id);
    return mapped(()=>disclosure.revoke(c.user.id,decision));
  });
  r.get(path+'/recipient',['service'], (c: AuthedCtx) => {
    const p=params(c);
    return mapped(()=>eta.read(c.user.id,p.booking,p.tow));
  });
  r.get(path+'/estimate',['tow'], (c: AuthedCtx) => {
    const p=params(c);
    return mapped(()=>eta.read(c.user.id,p.booking,p.tow,'tow'));
  });
  r.post(path+'/estimate',['tow'], (c: AuthedCtx) => {
    const p=params(c);
    return mapped(()=>eta.update(c.user.id,p.booking,p.tow,c.body));
  });
}
