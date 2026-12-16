export const COURIER_PICKUP_REASONS = [
  {id:'missing',label:'Товара нет на складе',draft:'Не удалось забрать отправление: товара нет на складе.'},
  {id:'mismatch',label:'На складе другое отправление',draft:'Не удалось забрать отправление: на складе другое отправление.'},
  {id:'not_released',label:'Склад не выдаёт отправление',draft:'Не удалось забрать отправление: склад не выдаёт отправление.'},
  {id:'other',label:'Другая причина',draft:'Не удалось забрать отправление.'},
] as const;
export function readCourierPickupReason(value:string|null) {
  return COURIER_PICKUP_REASONS.find(reason=>reason.id===value);
}
export function courierPickupHelpHref(deliveryId:string,reason:typeof COURIER_PICKUP_REASONS[number]['id']) {
  return '#/support/new?'+new URLSearchParams({delivery:deliveryId,pickupIssue:reason});
}
export function canReportCourierPickupIssue(status:unknown,fresh:boolean):boolean {
  return fresh && status==='assigned';
}
