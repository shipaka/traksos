const states=['pending','published','accepted_intent','declined_intent','withdrawn','revoked','superseded','expired','closed'] as const;
export type PerformerGrantState=typeof states[number];
export interface GrantKey {orderId:string;offerId:string;revision:number}
export interface GrantCompensation {grossCallOutKopecks:number;performerCommissionKopecks:number;performerNetCallOutKopecks:number}
export interface GrantPreview extends GrantKey {
  service:string;callOutTotalKopecks:number;currency:'RUB';
  arrivalFrom:string;arrivalTo:string;expiresAt:string;roadEtaMinutes:number|null;digest:string|null;compensation:GrantCompensation|null;
}
export interface GrantItem {
  offer:GrantPreview;state:PerformerGrantState;customerDecision:'accept'|'decline'|null;mayWithdraw:boolean;
}
export type GrantCursor=Pick<GrantKey,'offerId'|'revision'>;
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,k:readonly string[])=>Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const id=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const num=(v:unknown,min:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
const date=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const services=['electric','air','autonomy','tyre','hydraulics','diag','tow'];
export function grantKey(v:GrantPreview):GrantKey{return {orderId:v.orderId,offerId:v.offerId,revision:v.revision};}
export function decodeGrantPreview(v:unknown,expected?:GrantKey):GrantPreview|null{
  if(!obj(v)||!exact(v,['orderId','offerId','revision','service','callOutTotalKopecks','currency','arrivalFrom','arrivalTo','expiresAt','roadEtaMinutes','compensation','digest'])||
    !id(v.orderId)||!id(v.offerId)||!num(v.revision,1)||typeof v.service!=='string'||!services.includes(v.service)||
    !num(v.callOutTotalKopecks,0)||v.currency!=='RUB'||!date(v.arrivalFrom)||!date(v.arrivalTo)||!date(v.expiresAt)||
    !(v.expiresAt<=v.arrivalFrom&&v.arrivalFrom<v.arrivalTo)||!(v.roadEtaMinutes===null||num(v.roadEtaMinutes,1))||
    !(v.digest===null||(typeof v.digest==='string'&&/^[0-9a-f]{64}$/.test(v.digest))))return null;
  if(v.compensation===null){if(v.digest!==null)return null;}
  else{
    const c=v.compensation;
    if(v.digest===null||!obj(c)||!exact(c,['grossCallOutKopecks','performerCommissionKopecks','performerNetCallOutKopecks'])||
      !num(c.grossCallOutKopecks,0)||!num(c.performerCommissionKopecks,0)||!num(c.performerNetCallOutKopecks,0)||
      c.grossCallOutKopecks>v.callOutTotalKopecks||c.performerCommissionKopecks>500000||
      c.grossCallOutKopecks-c.performerCommissionKopecks!==c.performerNetCallOutKopecks)return null;
  }
  if(expected&&(v.orderId!==expected.orderId||v.offerId!==expected.offerId||v.revision!==expected.revision))return null;
  return v as unknown as GrantPreview;
}
export function decodeGrantInbox(v:unknown,after:GrantCursor|null){
  if(!obj(v)||!exact(v,['items','next'])||!Array.isArray(v.items)||v.items.length>30)return null;
  let previous=after;
  const items:GrantItem[]=[];
  for(const raw of v.items){
    if(!obj(raw)||!exact(raw,['offer','state','customerDecision','mayWithdraw']))return null;
    const offer=decodeGrantPreview(raw.offer);
    if(!offer||typeof raw.state!=='string'||!(states as readonly string[]).includes(raw.state)||
      ![null,'accept','decline'].includes(raw.customerDecision as string|null)||typeof raw.mayWithdraw!=='boolean')return null;
    if(previous&&(offer.offerId>previous.offerId||(offer.offerId===previous.offerId&&offer.revision>=previous.revision)))return null;
    previous=offer;
    if((raw.state==='accepted_intent'&&raw.customerDecision!=='accept')||
      (raw.state==='declined_intent'&&raw.customerDecision!=='decline')||
      (raw.state==='pending'&&(raw.customerDecision!==null||raw.mayWithdraw))||
      (raw.state==='withdrawn'&&raw.mayWithdraw))return null;
    items.push({offer,state:raw.state as PerformerGrantState,customerDecision:raw.customerDecision as GrantItem['customerDecision'],mayWithdraw:raw.mayWithdraw});
  }
  let next:GrantCursor|null=null;
  if(v.next!==null){
    if(!obj(v.next)||!exact(v.next,['offerId','revision'])||!id(v.next.offerId)||!num(v.next.revision,1)||
      items.length!==30||v.next.offerId!==previous?.offerId||v.next.revision!==previous?.revision)return null;
    next={offerId:v.next.offerId,revision:v.next.revision};
  }
  return {items,next};
}
export function decodeGrantAction(raw:unknown,action:'confirm'|'withdraw'){
  return obj(raw)&&exact(raw,['kind','replayed'])&&raw.kind===(action==='confirm'?'published':'withdrawn')&&typeof raw.replayed==='boolean';
}
export const grantStateLabels:Record<PerformerGrantState,string>={
  pending:'Ожидает вашего согласия',published:'Предложение опубликовано',accepted_intent:'Клиент выразил согласие',
  declined_intent:'Клиент отказался',withdrawn:'Согласие отозвано',revoked:'Разрешение отозвано',
  superseded:'Есть более новая редакция приглашения',expired:'Срок истёк',closed:'Поиск изменился или закрыт',
};
