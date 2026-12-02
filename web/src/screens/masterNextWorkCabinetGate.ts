import type {ConsentGrant} from './masterNextWorkConsentView.ts';
import {validConsentGrant} from './masterNextWorkConsentView.ts';
import type {MasterHintGrant} from './masterNextWorkHintView.ts';

export interface CabinetContext{
  managementEnabled:boolean;production:boolean;online:boolean;foreground:boolean;
  performerMode:boolean;masterRole:boolean;actorId:string|null;sessionMatches:boolean;
}
export interface CurrentCompletion{
  completedOrderId:string;performerId:string;status:'completed';generation:number;
}
const uuid=(x:unknown)=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
export function cabinetAllowed(c:CabinetContext,g:ConsentGrant|null,live:(g:ConsentGrant)=>boolean):g is ConsentGrant{
  if(c.managementEnabled!==true||c.production!==true||c.online!==true||c.foreground!==true||
    c.performerMode!==true||c.masterRole!==true||c.sessionMatches!==true||
    !validConsentGrant(g)||c.actorId!==g.actorId)return false;
  try{return live(g)===true;}catch{return false;}
}
export function completionAllowed(g:ConsentGrant,c:CurrentCompletion|null,live:(c:CurrentCompletion)=>boolean):c is CurrentCompletion{
  if(!validConsentGrant(g)||!c||c.performerId!==g.actorId||!uuid(c.completedOrderId)||
    c.status!=='completed'||!Number.isSafeInteger(c.generation)||c.generation<0)return false;
  try{return live(c)===true;}catch{return false;}
}
export function sameCompletion(a:CurrentCompletion,b:CurrentCompletion|null):boolean{
  return !!b&&a.completedOrderId===b.completedOrderId&&a.performerId===b.performerId&&
    a.generation===b.generation&&a.status===b.status;
}
export function hintMatches(h:MasterHintGrant,g:ConsentGrant,c:CurrentCompletion):boolean{
  return h.enabled===true&&h.masterId===g.actorId&&h.sessionMarker===g.sessionMarker&&
    h.completedOrderId===c.completedOrderId&&c.performerId===g.actorId&&c.status==='completed';
}
/** Consume the local lease and call only the existing incoming view. */
export function consumeCabinetHint(check:()=>boolean,revoke:()=>void,openIncoming:()=>void):boolean{
  try{
    if(check()!==true||check()!==true){revoke();return false;}
    revoke();openIncoming();return true;
  }catch{revoke();return false;}
}
