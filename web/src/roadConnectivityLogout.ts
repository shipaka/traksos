import {deriveRoadLocalSession,localSessionKey,type RoadLocalSession} from './roadConnectivitySession.ts';
import {revokeRoadLocalSession} from './roadConnectivityStore.ts';

export const ROAD_LOGOUT_WARNING='При подтверждённом выходе локальные отметки о связи этой сессии будут удалены с устройства. Если они ещё не поступили на сервер, сведения будут потеряны. Уже принятые сервером отметки не отменяются.';
export type LogoutAttempt=Readonly<{accountId:string;bearer:string;epoch:string}>;
export type LogoutCompletion=Readonly<
  {kind:'confirmed';accountId:string;epoch:string;reply:unknown}|
  {kind:'local_only'|'rejected'|'uncertain'}>;
export type RoadLogoutResult=Readonly<
  {state:'cleared';removed:number}|
  {state:'skipped';reason:'not_confirmed'|'different_attempt'|'already_used'}|
  {state:'failed';reason:'local_cleanup_unconfirmed'}>;
export type PreparedRoadLogout=Readonly<{finish:(completion:LogoutCompletion)=>Promise<RoadLogoutResult>}>;
type Dependencies=Readonly<{
  // Must compare a live, authoritative account/session epoch, not a cached
  // offline identity or token equality alone. Epoch must not be reusable.
  isCurrent:(attempt:LogoutAttempt)=>boolean;
  confirmLocalLoss:(warning:string)=>boolean;
  purge?:(session:RoadLocalSession)=>Promise<number>;
}>;
function current(deps:Dependencies,attempt:LogoutAttempt):boolean{
  try{return deps.isCurrent(attempt)===true;}catch{return false;}
}
function validEpoch(x:unknown):x is string{return typeof x==='string'&&x.length>0&&x.length<=256;}
function isConfirmedReply(raw:unknown):boolean{
  return !!raw&&typeof raw==='object'&&!Array.isArray(raw)&&
    (raw as Record<string,unknown>).ok===true;
}
/** Prepare before calling the canonical logout endpoint. No mutation here.
 * Caller owns explicit logout, server authorization, timeout/active_job rules,
 * exact transport ACK attribution, and the final token/Android/UI transition.
 * A null result means no authorization for local deletion, NOT a blocked logout.
 */
export async function prepareRoadLogout(attempt:LogoutAttempt,deps:Dependencies):Promise<PreparedRoadLogout|null>{
  const fixed={accountId:attempt.accountId,bearer:attempt.bearer,epoch:attempt.epoch};
  if(!validEpoch(fixed.epoch)||!current(deps,fixed))return null;
  let session:RoadLocalSession;
  try{
    session=await deriveRoadLocalSession(fixed.bearer,fixed.accountId);
    localSessionKey(session);
    if(!current(deps,fixed)||deps.confirmLocalLoss(ROAD_LOGOUT_WARNING)!==true||!current(deps,fixed))return null;
  }catch{return null;}
  return prepared(session,fixed.epoch,deps.purge??revokeRoadLocalSession);
}
function prepared(session:RoadLocalSession,epoch:string,purge:(session:RoadLocalSession)=>Promise<number>):PreparedRoadLogout{
  const fixed={accountId:session.accountId,sessionTag:session.sessionTag};
  let used=false;
  return {finish:async(completion)=>{
    if(used)return {state:'skipped',reason:'already_used'};
    used=true;
    if(completion.kind!=='confirmed'||!isConfirmedReply(completion.reply))
      return {state:'skipped',reason:'not_confirmed'};
    if(completion.accountId!==fixed.accountId||completion.epoch!==epoch)
      return {state:'skipped',reason:'different_attempt'};
    // The owner supplies a transport-confirmed result for the captured attempt,
    // not the current user's identity. Only the OLD exact-session tag is used.
    // No token, redirect, UI or new-session mutation in this module.
    try{
      const removed=await purge({...fixed});
      if(!Number.isSafeInteger(removed)||removed<0)return {state:'failed',reason:'local_cleanup_unconfirmed'};
      return {state:'cleared',removed};
    }catch{return {state:'failed',reason:'local_cleanup_unconfirmed'};}
  }};
}
