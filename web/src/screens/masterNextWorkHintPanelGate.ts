import type {MasterHintGrant,MasterHintViewState} from './masterNextWorkHintView.ts';

export interface MasterHintPanelContext {
  enabled:boolean;
  actorId:string|null;
  masterRole:boolean;
  performerMode:boolean;
  foreground:boolean;
  online:boolean;
  production:boolean;
  sessionMatches:boolean;
}
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
export function masterHintPanelAllowed(c:MasterHintPanelContext,g:MasterHintGrant|null,
  isCurrent:(grant:MasterHintGrant)=>boolean):g is MasterHintGrant{
  if(c.enabled!==true||c.masterRole!==true||c.performerMode!==true||c.foreground!==true||
    c.online!==true||c.production!==true||c.sessionMatches!==true||!g||g.enabled!==true||
    !uuid(c.actorId)||g.masterId!==c.actorId||!uuid(g.completedOrderId)||
    !Number.isSafeInteger(g.generation)||g.generation<0||typeof g.sessionMarker!=='string'||
    !g.sessionMarker||g.sessionMarker.length>128)return false;
  try{return isCurrent(g)===true;}catch{return false;}
}
/** The callback is the existing incoming view only, never an accept action. */
export function openMasterHintIncoming(check:()=>boolean,state:()=>MasterHintViewState,
  invalidate:()=>void,openIncoming:()=>void):boolean{
  try{
    if(check()!==true||state()!=='existing_invite'||check()!==true){invalidate();return false;}
    invalidate();
    openIncoming();return true;
  }catch{invalidate();return false;}
}
