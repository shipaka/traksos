const blockers={
  price_review_required:'Владелец ещё не ознакомился с точной ценой.',
  confirmed_overlap:'Пересечение с подтверждённой записью.',
  active_job:'У мастера есть незавершённый выезд.',
  offers_missing:'Не все действующие документы опубликованы.',
  owner_terms_required:'Нужно принять действующие условия в своём кабинете.',
  performer_terms_required:'Исполнитель должен принять действующие условия.',
  financial_consent_required:'Потребуется отдельное финансовое согласие владельца.',
  live_payment_unavailable:'Реальная оплата пока недоступна.',
  scheduled_checkout_unreleased:'Оформление планового заказа ещё не открыто.',
} as const;
type Blocker=keyof typeof blockers;
export type Readiness={blockers:Blocker[];driverOrigin:boolean;approvalReason:string|null;checkedAt:string};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const known=(v:unknown):v is Blocker=>typeof v==='string'&&Object.hasOwn(blockers,v);
const mandatory:Blocker[]=['financial_consent_required','live_payment_unavailable','scheduled_checkout_unreleased'];
export function checkReadiness(value:unknown,expected:{reservationId:string;version:number;priceId:string}):Readiness{
  if(!obj(value)||value.kind!=='planned_checkout_readiness'||value.reservationId!==expected.reservationId||value.version!==expected.version||value.priceId!==expected.priceId||
    value.canCreateOrder!==false||value.bookingConfirmed!==false||value.orderCreated!==false||value.financialConsent!==false||value.livePaymentReady!==false||
    !Array.isArray(value.blockers)||!value.blockers.every(known)||new Set(value.blockers).size!==value.blockers.length||!mandatory.every(x=>(value.blockers as unknown[]).includes(x))||
    typeof value.driverOrigin!=='boolean'||(value.approvalReason!==null&&(typeof value.approvalReason!=='string'||value.approvalReason.length>300||!value.driverOrigin))||
    typeof value.checkedAt!=='string'||!Number.isFinite(Date.parse(value.checkedAt)))
    throw Error('Не удалось проверить готовность оформления');
  return {blockers:value.blockers as Blocker[],driverOrigin:value.driverOrigin,approvalReason:value.approvalReason,checkedAt:value.checkedAt};
}
export function readinessMessage(blocker:Blocker){return blockers[blocker];}
