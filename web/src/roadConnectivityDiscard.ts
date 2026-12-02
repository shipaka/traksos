import {type ConnectivityNote,parseNote,confirmsNote} from './roadConnectivityNote.ts';
import {decodeRoadCapability,explicitMissing} from './roadConnectivitySync.ts';
export type RoadDiscardDecision=Readonly<
  {kind:'recorded';receipt:unknown}|
  {kind:'eligible';reason:'expired'|'disabled'}|
  {kind:'blocked';reason:'available'|'clock'|'policy'}>;
export const ROAD_DISCARD_WARNING='Удалить только эту локальную отметку, если повторная отправка уже недоступна? Она могла поступить на сервер ранее. Удаление не отменяет запись на сервере и не создаёт новую заявку. Неотправленные сведения будут потеряны.';
/** Trusted read-only transport: exact scoped receipt then fresh capability.
 * This is permission to abandon a local record, NOT proof of non-delivery.
 * Never infer deletion eligibility from malformed or unavailable policy.
 */
export async function inspectRoadDiscard(note:ConnectivityNote,
  lookup:()=>Promise<unknown>,readCapability:()=>Promise<unknown>,
  stillCurrent:()=>boolean,now:()=>number=Date.now):Promise<RoadDiscardDecision>{
  const fixed=parseNote(note,note);
  if(!fixed||!stillCurrent())throw Error('Local note context changed');
  const prior=await lookup();
  if(!stillCurrent())throw Error('Local note context changed');
  if(confirmsNote(prior,fixed))return {kind:'recorded',receipt:prior};
  if(!explicitMissing(prior))throw Error('Unconfirmed receipt');
  const cap=decodeRoadCapability(await readCapability());
  if(!stillCurrent())throw Error('Local note context changed');
  if(!cap)return {kind:'blocked',reason:'policy'};
  const time=now(),age=time-Date.parse(fixed.observedAt);
  if(!Number.isSafeInteger(time)||!Number.isSafeInteger(age)||age<0)return {kind:'blocked',reason:'clock'};
  if(!cap.enabled)return {kind:'eligible',reason:'disabled'};
  return age>cap.maxAgeMs?{kind:'eligible',reason:'expired'}:{kind:'blocked',reason:'available'};
}
