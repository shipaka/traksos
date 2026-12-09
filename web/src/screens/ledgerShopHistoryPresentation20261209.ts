/** Read-only projection helpers. Never infer payment or delivery from a terminal order status. */
export function requireMatchingRecord<T extends {id:string}>(expected:string,record:T):T{
  if(!record||record.id!==expected)throw Error('Получен ответ другого запуска. Проверьте сохранённый ID.');
  return record;
}
export function requireMatchingLedgerCase<T extends {paymentId:string}>(expected:string,record:T):T{
  if(!record||record.paymentId!==expected)throw Error('Получен ответ другого случая сверки.');
  return record;
}
export function shopHistoryPage(hash:string):number{
  const raw=new URLSearchParams(hash.split('?')[1]??'').get('page');
  return raw!==null&&/^(0|[1-9][0-9]{0,3})$/.test(raw)&&Number(raw)<=1000?Number(raw):0;
}
export function shopHistoryRoute(vehicleId:string|undefined,page:number):string{
  return 'shop/history'+(vehicleId?'/'+encodeURIComponent(vehicleId):'')+(page>0?'?page='+page:'');
}
export function shopNoticeRoute(kind:string,id:unknown):string|null{
  return kind==='shop'&&typeof id==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(id)?'shop-notice/'+id:null;
}
export function confirmedCourierReceipt(order:{courierStatus?:unknown;courierReceivedAt?:unknown}):string|null{
  if(order.courierStatus!=='received'||typeof order.courierReceivedAt!=='string')return null;
  const date=new Date(order.courierReceivedAt);
  return Number.isFinite(date.getTime())?date.toISOString():null;
}
export function receiptReadCurrent(request:{revision:number;token:string|null},current:{revision:number;token:string|null}):boolean{
  return request.revision===current.revision&&!!request.token&&request.token===current.token;
}
