import {z} from 'zod';
import {workKinds,parseWorkPlan,type WorkPlan} from './stoWorkAssignments.ts';
const id=z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const base={organizationId:id,centerId:id,periodId:id,requestId:id};
const slot={bookingId:id,bayId:id,workerId:id,workKind:z.enum(workKinds),from:z.string(),until:z.string()};
const reason=z.string().trim().min(1).max(500);
const schema=z.discriminatedUnion('action',[
  z.object({...base,...slot,action:z.literal('create')}).strict(),
  z.object({...base,...slot,action:z.literal('replace'),priorPairId:id,reason}).strict(),
  z.object({...base,action:z.literal('cancel'),priorPairId:id,reason}).strict()
]);
export type JointCommand=z.infer<typeof schema>;
export function parseJointCommand(input:unknown):JointCommand{
  const c=schema.parse(input);
  if(c.action!=='cancel')jointWorkPlan(c);
  return c;
}
export function jointWorkPlan(c:Exclude<JointCommand,{action:'cancel'}>):WorkPlan{
  return parseWorkPlan({organizationId:c.organizationId,centerId:c.centerId,periodId:c.periodId,
    requestId:c.requestId,bookingId:c.bookingId,workerId:c.workerId,kind:c.workKind,from:c.from,until:c.until});
}
