type ReviewState={status?:string;unilateral_status?:string};
export function isSubmittedPerformerReview(o:ReviewState):boolean {
  return o.status==='disputed'||o.unilateral_status==='disputed'||o.unilateral_status==='pending_client';
}
export function performerReviewLabel(o:ReviewState):string {
  return o.status==='disputed'||o.unilateral_status==='disputed'?'Спор рассматривается':'Ожидаем подтверждения клиента';
}
export function performerReviewHeading(orders:ReviewState[]):string {
  return 'Сданные работы на проверке · '+orders.length;
}
export function performerOfferPlace(o:{address?:string|null;estimate?:{zoneName?:string|null}|null}):string {
  return o.address||o.estimate?.zoneName||'Адрес уточняется';
}
