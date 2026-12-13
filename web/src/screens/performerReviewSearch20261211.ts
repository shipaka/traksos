// Only the presentation order changes. A work review is not physical dispatch or payment.
type ReviewState={status?:string;unilateral_status?:string};
export function isSubmittedPerformerReview(order:ReviewState):boolean {
  return order.status==='disputed'||order.status==='pending_client'||
    (order.status==='awaiting_confirmation'&&['disputed','pending_client'].includes(order.unilateral_status??''));
}
export function performerReviewLabel(order:ReviewState):string {
  return order.status==='disputed'||order.unilateral_status==='disputed'?'Спор рассматривается':'Ожидаем подтверждения клиента';
}
export function performerOfferPlace(offer:{address?:string|null;estimate?:{zoneName?:string|null}|null}):string {
  return offer.address?.trim()||offer.estimate?.zoneName?.trim()||'Адрес уточняется';
}
