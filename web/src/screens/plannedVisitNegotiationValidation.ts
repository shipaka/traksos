import {supported,utc} from './plannedVisitIntentValidation.ts';
export type Side='owner'|'performer';
export type Status='proposed'|'selected'|'cancelled';
export type Receipt={kind:'planned_negotiation';id:string;intentId:string;performerId:string;status:Status;version:number;startsAt:string;endsAt:string;requestedStartsAt:string;requestedEndsAt:string;bookingConfirmed:false;orderCreated:false};
export type Negotiation=Receipt&{side:Side;service:string;deadline?:'elapsed'|'expired'|null};
export type Page={kind:'planned_negotiations';page:number;pageSize:30;hasMore:boolean;items:Negotiation[]};
export type Candidate={id:string;name:string|null;kind:'master'|'tow';favorite:boolean};
export type Candidates={kind:'planned_known_candidates';intentId:string;items:Candidate[];truncated:boolean;availabilityVerified:false};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const id=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const instant=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===(x.length===20?x.slice(0,-1)+'.000Z':x);
function span(a:unknown,b:unknown){return instant(a)&&instant(b)&&Date.parse(b)>Date.parse(a)&&Date.parse(b)-Date.parse(a)<=48*3600000;}
const invalid=()=>{throw Error('Не удалось проверить ответ планирования.');};
export function checkNegotiation(value:unknown):Receipt{
  if(!object(value)||value.kind!=='planned_negotiation'||!id(value.id)||!id(value.intentId)||!id(value.performerId)||
    typeof value.status!=='string'||!['proposed','selected','cancelled'].includes(value.status)||typeof value.version!=='number'||!Number.isSafeInteger(value.version)||value.version<1||
    !span(value.startsAt,value.endsAt)||!span(value.requestedStartsAt,value.requestedEndsAt)||value.bookingConfirmed!==false||value.orderCreated!==false)return invalid();
  return value as Receipt;
}
export type TimeCheck={kind:'planned_time_check';reservationId:string;version:number;startsAt:string;endsAt:string;
 checkedAt:string;overlap:boolean;activeJob:boolean;availabilityVerified:false;slotReserved:false};
export function checkPlannedTime(value:unknown,row:Receipt):TimeCheck{
  if(!object(value)||value.kind!=='planned_time_check'||row.status!=='selected'||value.reservationId!==row.id||value.version!==row.version||
    !instant(value.startsAt)||!instant(value.endsAt)||!instant(value.checkedAt)||Date.parse(value.startsAt)!==Date.parse(row.startsAt)||
    Date.parse(value.endsAt)!==Date.parse(row.endsAt)||Date.parse(value.checkedAt)>=Date.parse(row.startsAt)||
    typeof value.overlap!=='boolean'||typeof value.activeJob!=='boolean'||value.availabilityVerified!==false||value.slotReserved!==false)return invalid();
  return value as TimeCheck;
}
export function checkNegotiationPage(value:unknown,page:number,side:Side):Page{
  if(!object(value)||value.kind!=='planned_negotiations'||value.page!==page||value.pageSize!==30||typeof value.hasMore!=='boolean'||!Array.isArray(value.items)||value.items.length>30||(value.hasMore&&value.items.length!==30))return invalid();
  const ids=new Set<string>();
  for(const x of value.items){
    const row=checkNegotiation(x);
    if(!object(x)||x.side!==side||!id(x.performerId)||typeof x.service!=='string'||!supported.includes(x.service)||ids.has(row.id))return invalid();
    if(x.deadline!=null&&(row.status==='cancelled'?x.deadline!=='expired':x.deadline!=='elapsed'))return invalid();
    ids.add(row.id);
  }
  return value as Page;
}
export function checkCandidates(value:unknown,intentId:string):Candidates{
  if(!object(value)||value.kind!=='planned_known_candidates'||value.intentId!==intentId||value.availabilityVerified!==false||typeof value.truncated!=='boolean'||!Array.isArray(value.items)||value.items.length>30||(value.truncated&&value.items.length!==30))return invalid();
  const ids=new Set<string>();
  for(const x of value.items){
    if(!object(x)||!id(x.id)||ids.has(x.id)||(x.name!==null&&typeof x.name!=='string')||typeof x.kind!=='string'||!['master','tow'].includes(x.kind)||typeof x.favorite!=='boolean')return invalid();
    ids.add(x.id);
  }
  return value as Candidates;
}
export function localMoscow(value:string){
  return new Date(Date.parse(value)+10800000).toISOString().slice(0,16);
}
export function selectionSpan(start:string,end:string,now=Date.now()){
  const startsAt=utc(start),endsAt=utc(end);
  if(!startsAt||!endsAt||Date.parse(startsAt)<=now||!span(startsAt,endsAt))return null;
  return {startsAt,endsAt};
}
export function checkAction(value:unknown,expected:{id:string;intentId:string;performerId:string;version:number;status:'selected'|'cancelled';startsAt?:string;endsAt?:string}){
  const row=checkNegotiation(value);
  if(row.id!==expected.id||row.intentId!==expected.intentId||row.performerId!==expected.performerId||row.version!==expected.version+1||row.status!==expected.status||
    (expected.startsAt!==undefined&&Date.parse(row.startsAt)!==Date.parse(expected.startsAt))||(expected.endsAt!==undefined&&Date.parse(row.endsAt)!==Date.parse(expected.endsAt)))return invalid();
  return row;
}

/** A cancelled or already selected replay is not a new invitation. */
export function checkInvitation(value:unknown,expected:{intentId:string;performerId:string}):Receipt {
  const row=checkNegotiation(value);
  if(row.intentId!==expected.intentId||row.performerId!==expected.performerId) return invalid();
  if(row.status!=='proposed'){
    const error=Error(row.status==='cancelled'?'Переговоры уже отменены. Проверьте список переговоров.':'Мастер уже ответил. Проверьте список переговоров.');
    error.name='InvitationAlreadyResolved';throw error;
  }
  return row;
}
export function selectionIssue(start:string,end:string,now=Date.now()):string|null {
  const a=utc(start),b=utc(end);
  if(!a||!b)return 'Укажите начало и конец интервала по МСК.';
  if(Date.parse(a)<=now)return 'Интервал истёк. Укажите новое будущее время; это не подтверждает доступность.';
  if(Date.parse(b)<=Date.parse(a))return 'Конец должен быть позже начала.';
  if(Date.parse(b)-Date.parse(a)>48*3600000)return 'Интервал не должен превышать 48 часов.';
  return null;
}
export function planningDeadlineLabel(row:Pick<Negotiation,'deadline'|'side'>):string|null {
  if(row.deadline==null)return null;
  const state=row.deadline==='expired'?'Срок предложения истёк.':'Время предложения уже наступило.';
  return state+' Брони нет. '+(row.side==='owner'
    ?'Если выезд ещё нужен, создайте новый запрос с будущим временем.'
    :'Если выезд ещё нужен, владелец может создать новый запрос.');
}
export function negotiationTimeLabel(row:Receipt):string {
  if(row.status==='proposed')return 'Мастер ещё не ответил';
  if(row.status==='cancelled')return 'Отменённое предложение — не участвует в сравнении';
  return Date.parse(row.startsAt)===Date.parse(row.requestedStartsAt)&&Date.parse(row.endsAt)===Date.parse(row.requestedEndsAt)?'На ваше время':'Другое время';
}
