import type { Db } from '../db/index.ts';
import { z } from 'zod';
import { type Router, type AuthedCtx, parse } from './router.ts';
import { FleetMaintenanceDates } from '../services/fleetMaintenanceDates.ts';
import { getFleetReminderDays, setFleetReminderDays } from '../services/fleetMaintenanceReminders.ts';

const dateEdit=z.object({
  kind:z.enum(['maintenance','inspection']),
  dueOn:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  expectedRevisionId:z.string().regex(/^[1-9][0-9]{0,18}$/).nullable(),
}).strict();
const reminderDays=z.array(z.number().int().min(0).max(366)).max(12);
const reminderEdit=z.object({leadDays:reminderDays,expectedLeadDays:reminderDays.optional()}).strict();

/** Existing garage and fleet namespace; owner identity is never a body field. */
export function registerFleetMaintenanceRoutes(r:Router,db:Db) {
  const dates=new FleetMaintenanceDates(db);
  r.get('/api/vehicles/:id/maintenance-dates',['client'],async(c:AuthedCtx)=>
    ({items:await dates.current(c.user.id,c.params.id)}));
  r.put('/api/vehicles/:id/maintenance-dates',['client'],async(c:AuthedCtx)=>{
    const b=parse(dateEdit,c.body);
    return {item:await dates.record(c.user.id,c.params.id,b.kind,b.dueOn,b.expectedRevisionId)};
  });
  r.get('/api/fleet/maintenance-reminders',['client'],async(c:AuthedCtx)=>
    ({leadDays:await getFleetReminderDays(db,c.user.id)}));
  r.put('/api/fleet/maintenance-reminders',['client'],async(c:AuthedCtx)=>{
    const b=parse(reminderEdit,c.body);
    return {leadDays:await setFleetReminderDays(db,c.user.id,b.leadDays,b.expectedLeadDays)};
  });
}
