import {z} from 'zod';
const uuid=z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const scope={organizationId:uuid,centerId:uuid,periodId:uuid};
const iso=z.string().refine(v=>Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v);
const request={...scope,requestId:uuid};
export const bayCommand=z.discriminatedUnion('kind',[
  z.object({...request,kind:z.literal('create'),label:z.string().trim().min(1).max(120)}).strict(),
  z.object({...request,kind:z.literal('observe'),bayId:uuid,expectedObservationId:uuid.nullable(),
    state:z.enum(['free','occupied','unavailable']),bookingId:uuid.nullable()}).strict(),
  z.object({...request,kind:z.literal('plan'),bayId:uuid,bookingId:uuid,from:iso,until:iso}).strict(),
  z.object({...scope,kind:z.literal('cancel'),planId:uuid,reason:z.string().trim().min(1).max(500)}).strict(),
]);
export type BayCommand=z.infer<typeof bayCommand>;
export function parseBayCommand(raw:unknown):BayCommand{
  const c=bayCommand.parse(raw);
  if(c.kind==='observe'&&c.state!=='occupied'&&c.bookingId!==null)throw Error('invalid observation');
  if(c.kind==='plan'&&(Date.parse(c.until)<=Date.parse(c.from)||Date.parse(c.until)-Date.parse(c.from)>86400000))
    throw Error('invalid plan');
  return c;
}
export function fitsBayPlan(from:string,until:string,now:Date,bookingCreatedAt:Date,legalUntil:Date|null):boolean{
  const a=Date.parse(from),b=Date.parse(until),n=now.getTime(),c=bookingCreatedAt.getTime(),l=legalUntil?.getTime();
  return [a,b,n,c].every(Number.isFinite)&&a>=n&&a>=c&&b>a&&b-a<=86400000&&
    b<=n+31*86400000&&(l===undefined||(Number.isFinite(l)&&b<=l));
}
