const states=['awaiting_consent','search_closed','offer_unavailable','quote_changed',
  'payment_unavailable','payment_review_required','booking_review_required','ready_for_review'] as const;
export type ExecutionState=typeof states[number];
export interface ExecutionView {state:ExecutionState;checkedAt:string}
export function decodeExecutionView(v:unknown):ExecutionView|null{
  if(!v||typeof v!=='object'||Array.isArray(v))return null;
  const x=v as Record<string,unknown>;
  if(Object.keys(x).length!==2||!Object.hasOwn(x,'state')||!Object.hasOwn(x,'checkedAt')||
    typeof x.state!=='string'||!(states as readonly string[]).includes(x.state)||
    typeof x.checkedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x.checkedAt)||
    !Number.isFinite(Date.parse(x.checkedAt))||new Date(x.checkedAt).toISOString()!==x.checkedAt)return null;
  return {state:x.state as ExecutionState,checkedAt:x.checkedAt};
}
export const executionCopy:Record<ExecutionState,{title:string;description:string}>={
  awaiting_consent:{title:'Согласие не зафиксировано',description:'Сначала выберите действующее предложение и подтвердите условия.'},
  search_closed:{title:'Поиск изменился',description:'Проверьте текущий статус заявки в её карточке.'},
  offer_unavailable:{title:'Предложение недоступно',description:'Условия или доступность исполнителя изменились. Проверьте актуальные предложения.'},
  quote_changed:{title:'Стоимость требует нового согласования',description:'Сохранённые условия не совпадают с текущим расчётом.'},
  payment_unavailable:{title:'Способ оплаты недоступен',description:'Новый платёж не создавался. Дальнейшее назначение недоступно.'},
  payment_review_required:{title:'Требуется проверка оплаты',description:'Действующее подтверждение платёжного покрытия не установлено. Списание не выполняется.'},
  booking_review_required:{title:'Требуется проверка времени выезда',description:'Условия фактического резервирования ещё не подтверждены.'},
  ready_for_review:{title:'Условия готовы к дальнейшему рассмотрению',description:'Это результат проверки, а не назначение, резервирование или подтверждение оплаты.'},
};
