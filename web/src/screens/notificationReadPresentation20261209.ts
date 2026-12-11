// Presentation only: the destination's normal server ACL remains authoritative.
export type HistoryNotice = {
  id:number; title?:string; body:string; kind:string; created_at:string; read_at:string|null;
  data?:{orderId?:string;ticketId?:string;claimId?:string;caseId?:string;handoffId?:string;shopOrderId?:string;courierDeliveryId?:string};
};
const safeId=(value:unknown):value is string=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(value);
export function additionalNoticeDestination(n:HistoryNotice,roles:readonly string[]):{path:string|null;unavailable?:string}{
  const d=n.data;
  if(safeId(d?.caseId)){
    if(roles.includes('admin')||roles.includes('moderator'))return {path:'admin/case/'+d.caseId};
    // A customer may still open their own associated order, but not a staff case.
    if(!safeId(d?.orderId)&&!safeId(d?.claimId)&&!safeId(d?.ticketId))
      return {path:null,unavailable:'Дело модерации недоступно в вашем кабинете.'};
  }
  if(safeId(d?.handoffId))return {path:'ecu-handoff/'+d.handoffId};
  return {path:null};
}
export function legacyNoticeDestination(n:HistoryNotice):string|null{
  const d=n.data;
  if(safeId(d?.claimId))return 'warranty/'+d.claimId;
  if(safeId(d?.orderId))return 'order/'+d.orderId;
  if(safeId(d?.ticketId))return 'support/'+d.ticketId;
  if(n.kind==='verification')return 'work/docs';
  if(n.kind==='balance')return 'work';
  if(n.kind==='pricing')return 'profile';
  return null;
}
export function noticeReadLabel(n:Pick<HistoryNotice,'title'|'body'|'read_at'>):string{
  return 'Уведомление: '+(n.title??'TrakSOS')+'. '+(n.read_at?'Прочитано':'Не прочитано')+
    (n.body.trim()?'. '+n.body.trim():'');
}
// Only explicitly classified transport errors allow retention of the current
// authenticated page. Unknown, denied or session-changed errors fail closed.
export function mayRetainNotificationSnapshot(status:number,code:string):boolean{
  return code==='network'&&status===0||status===429||status>=500&&status<=599;
}
export function allReadResult(unread:number|null):string{
  return unread===null?'Не удалось подтвердить отметку всех уведомлений. Обновите список перед повтором.':
    unread===0?'Повторная проверка: непрочитанных уведомлений нет.':
    'Повторная проверка: непрочитанных уведомлений — '+unread+'. Можно отметить их отдельно.';
}
