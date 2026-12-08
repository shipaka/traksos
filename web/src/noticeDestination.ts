type NoticeLink={kind:string;title?:string;data?:{orderId?:string;ticketId?:string;bookingId?:string;requestId?:string;centerId?:string}};
const segment=(id:unknown)=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id)?encodeURIComponent(id):null;
/** Resolve only known resource fields and known event kinds; server ACL still applies. */
export function noticeDestination(n:NoticeLink,roles:readonly string[]):string|null{
  const d=n.data??{};
  const order=segment(d.orderId),ticket=segment(d.ticketId),booking=segment(d.bookingId),request=segment(d.requestId);
  if(order)return 'order/'+order;
  if(ticket)return 'support/'+ticket;
  if(n.kind==='booking'&&booking)return 'booking/'+booking;
  if(n.kind==='vehicle_service'&&request&&n.title==='Готовый страховой полис')return 'insurance/request/'+request;
  if(n.kind==='verification'){
    if(roles.includes('service')&&(segment(d.centerId)||n.title==='Сервис проверен'||(!roles.some(r=>['master','tow','ecu'].includes(r))&&n.title==='Проверка не пройдена')))return 'base';
    if(roles.some(r=>['master','tow','ecu'].includes(r)))return 'work/docs';
    return null;
  }
  if(n.kind==='balance')return 'work';
  if(n.kind==='pricing')return 'profile';
  return null;
}
