/** A phone consultation goes directly from acceptance to the client's decision. */
export function consultationStage(order: {service?:string;status?:string}, client=false) {
  if (order.service !== 'consult') return null;
  if (order.status === 'accepted') return 'Принята';
  if (order.status === 'awaiting_confirmation') return client ? 'Подтвердите консультацию' : 'Ждём клиента';
  return null;
}
