import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { bad, forbidden, parse, type Router, type AuthedCtx } from './router.ts';
import { TowServiceHandoffBinding, type BindingRole, type BindingSource } from '../services/towServiceHandoffBinding.ts';

const id = z.string().uuid();
const order = z.object({ id, role:z.enum(['client','tow']) }).strict();
const booking = z.object({ id, role:z.enum(['client','service']) }).strict();

/** Explicit opt-in; callers must mount beside existing handoff routes and
 * never expose this registrar to an administrator's simulated role. */
export function registerTowServiceHandoffBindingRoutes(r:Router,db:Db,enabled:unknown=false) {
  if (enabled !== true || db.driver !== 'pg') return;
  const binding = new TowServiceHandoffBinding(db);
  const read = (c:AuthedCtx,source:BindingSource,p:{id:string;role:BindingRole}) => {
    if (c.query.toString()) throw bad('handoff_unexpected_query');
    if (!c.user.roles.includes(p.role) || c.user.status !== 'active' ||
      (p.role === 'client' && c.user.owner_id !== null)) throw forbidden();
    return binding.read(c.user.id,p.role,source,p.id);
  };
  r.get('/api/orders/:id/tow-handoff-binding/:role',['client','tow'],
    (c:AuthedCtx)=>read(c,'order',parse(order,c.params)));
  r.get('/api/bookings/:id/tow-handoff-binding/:role',['client','service'],
    (c:AuthedCtx)=>read(c,'booking',parse(booking,c.params)));
}
