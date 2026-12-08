/** These are server booking states, never inferred from invoice amount. */
export const STO_DELIVERY_STATES=['ready','invoiced','disputed'] as const;
export type StoDeliveryState=typeof STO_DELIVERY_STATES[number];
export const STO_DELIVERY_LABELS:Record<StoDeliveryState,string>={
  ready:'Готово к выдаче',invoiced:'Ждёт расчёта',disputed:'Спор по работам'
};
export const STO_DELIVERY_NEXT:Record<StoDeliveryState,string>={
  ready:'Проверьте перечень работ и оформите счёт в карточке ремонта.',
  invoiced:'Ожидайте сверки работ клиентом. Не выставляйте повторный счёт.',
  disputed:'Ожидайте решения модератора. Не подтверждайте выдачу или оплату как завершённую.'
};
export function stoDeliveryState(value:unknown):StoDeliveryState|undefined{
  return STO_DELIVERY_STATES.find(state=>state===value);
}
export function stoDeliveryRows<T extends {status?:unknown}>(rows:T[],state:StoDeliveryState):T[]{
  return rows.filter(row=>row.status===state);
}
