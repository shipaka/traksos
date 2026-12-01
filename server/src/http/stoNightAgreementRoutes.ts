import { z } from 'zod';
import { sha256 } from '../util.ts';
import { HttpError, parse, type Router, type AuthedCtx } from './router.ts';
import type { NightAgreementService } from '../services/stoNightAgreement.ts';

const binding = {
  expectedRevision:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER-1),
  expectedBookingRevision:z.string().regex(/^[1-9][0-9]{0,18}$/),
  expectedScheduleRevision:z.string().regex(/^[1-9][0-9]{0,18}:[a-zA-Z0-9_-]{1,48}$/),
};
const local = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
const command = z.discriminatedUnion('kind',[
  z.object({...binding,kind:z.literal('propose'),startLocal:local,endLocal:local,
    expiresMs:z.number().int().min(0).max(8_640_000_000_000_000)}).strict(),
  z.object({...binding,kind:z.literal('accept')}).strict(),
  z.object({...binding,kind:z.literal('withdraw')}).strict(),
]);
function scope(c:AuthedCtx) {
  const header=c.req.headers.authorization;
  if (!header?.startsWith('Bearer ') || !header.slice(7).trim() || header.length>4096)
    throw new HttpError(401,'unauthorized','Войдите снова');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(c.params.id))
    throw new HttpError(404,'not_found','Запись не найдена');
  return {sessionHash:sha256(header.slice(7)),bookingId:c.params.id};
}
async function mapped<T>(work:()=>Promise<T>):Promise<T> {
  try {return await work();}
  catch(e) {
    // Match only the domain's known failures; unexpected DB errors remain 500.
    if (!(e instanceof Error) || e instanceof HttpError) throw e;
    if (e.message==='not_found') throw new HttpError(404,'not_found','Запись не найдена');
    if (['revision_conflict','binding_conflict','booking_not_negotiable','agreement_not_found',
      'acceptance_not_allowed','withdrawal_not_allowed','withdraw_confirmed_before_replacing'].includes(e.message))
      throw new HttpError(409,e.message,'Согласование изменилось или недоступно. Обновите карточку.');
    if (['invalid_local_time','invalid_expiry','outside_night_window'].includes(e.message))
      throw new HttpError(400,e.message,'Проверьте ночной интервал и срок подтверждения');
    throw e;
  }
}

/** No routes at all unless explicitly mounted with a reviewed service. */
export function registerStoNightAgreementRoutes(r:Router, options:{
  enabled:boolean; service:NightAgreementService;
}) {
  if (!options.enabled) return;
  const roles=['client','driver','service'];
  r.get('/api/bookings/:id/night-agreement',roles,(c:AuthedCtx)=>{
    const {sessionHash,bookingId}=scope(c);
    return mapped(()=>options.service.read(sessionHash,bookingId));
  });
  r.post('/api/bookings/:id/night-agreement',roles,(c:AuthedCtx)=>{
    const {sessionHash,bookingId}=scope(c);
    const body=parse(command,c.body);
    return mapped(()=>options.service.change(sessionHash,{...body,bookingId}));
  });
}
