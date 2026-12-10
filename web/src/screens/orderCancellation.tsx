import { useLayoutEffect, useRef, useState } from 'react';
import { post } from '../api.ts';
import { useAction } from '../ui.tsx';

export function Cancel({ id, status, consult, onDone }: { id: string; status: string; consult?: boolean; onDone: () => void }) {
  const { busy, run } = useAction();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const trigger=useRef<HTMLButtonElement>(null);
  const restore=useRef(false);
  useLayoutEffect(()=>{if(!open&&restore.current){restore.current=false;trigger.current?.focus();}},[open]);
  const reasons = consult ? ['Разобрался сам', 'Мастер не отвечает', 'Долго ждать', 'Ошибся с заявкой'] : ['Завелась сама', 'Нашёл другого мастера', 'Долго ждать', 'Ошибся с заявкой'];
  if (!open) return <button ref={trigger} className="btn ghost" onClick={() => setOpen(true)}>Отменить заявку</button>;
  return (
    <div className="card">
      <b>Отменить заявку?</b>
      {!consult && <div className="stack">
        <b>Условия отмены выезда</b>
        <span className="note">До назначения исполнителя — 0% стоимости выезда. Принял заявку, но не выехал — 25%. Выехал, но не достиг половины маршрута — 50%. Проехал половину маршрута или прибыл — 100%.</span>
        <span className="note">Процент применяется к согласованной стоимости выезда. Сервисный сбор и возврат предоплаты рассчитываются отдельно по условиям заявки. Если GPS не позволяет достоверно определить этап, расчёт может потребовать проверки.</span>
        <span className="note">Это правила, а не окончательная сумма списания. Итог зависит от подтверждённого этапа на момент отмены; сведения о платеже и возврате будут доступны в заявке.</span>
      </div>}
      {status !== 'searching' && consult && <span className="note">Если мастер не вышел на связь, укажите причину. Итог отмены зависит от подтверждённого этапа и условий заявки; состояние расчёта и возврата проверяется отдельно.</span>}
      <div className="scroll-x">{reasons.map((r) => <button key={r} className="chip" aria-pressed={reason === r} disabled={busy} onClick={() => setReason(r)}>{r}</button>)}</div>
      <button className="btn bad" disabled={busy || !reason} onClick={() => run(() => post(`/api/orders/${id}/cancel`, { reason }), 'Заявка отменена').then((r) => r && onDone())}>Отменить</button>
      {busy&&<p role="status">Отправляем отмену. Запрос уже нельзя остановить этой кнопкой.</p>}
      <button className="btn ghost" disabled={busy} onClick={() => { setReason(''); restore.current=true; setOpen(false); }}>Не отменять</button>
    </div>
  );
}
