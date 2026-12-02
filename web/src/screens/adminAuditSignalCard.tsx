import {adminAuditSignalView,auditViewCategories,type AuditCardScope,type AuditCardEnvelope} from './adminAuditSignalView.ts';
type Props={current:AuditCardScope|null;envelope:AuditCardEnvelope|null;nowMs:number;foreground:boolean;connected:boolean};
const labels={role_change:'Изменение ролей',financial_adjustment:'Финансовые корректировки',sensitive_settings:'Важные настройки'};
const date=new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',dateStyle:'short',timeStyle:'short'});
// Existing #338 owner cabinet slot only; parent controls lifetime, no fetch/cache/actions.
export function AdminAuditSignalCard({current,envelope,nowMs,foreground,connected}:Props){
  const view=adminAuditSignalView(current,envelope,nowMs,foreground,connected);
  if(view.status==='hidden')return null;
  return <section className="stack" aria-label="Сигналы административного аудита">
    <h3>Сигналы административного аудита</h3>
    <p className="note">Только поддерживаемые виды действий. Сигнал не доказывает нарушение и не является основанием для автоматической блокировки.</p>
    {view.status!=='available'?<p className="note" role="status">Данные сейчас недоступны. Отсутствие данных не означает отсутствие отклонений.</p>:<>
      <p className="note">Период (UTC): {date.format(new Date(view.fromMs))} — до {date.format(new Date(view.toMs))}, не включая конец периода.</p>
      <div className="rows">{auditViewCategories.map(k=><div className="list-item" key={k}>
        <div className="stack" style={{gap:4,minWidth:0}}>
          <b>{labels[k]}</b><span className="note">Предупреждения: {view.counts[k].warning}</span>
        </div><span className="pill">Критические: {view.counts[k].critical}</span>
      </div>)}</div>
      <p className="note">Число сигналов по сочетаниям сотрудник/категория, не число действий.</p>
      <p className="note">Чувствительные события без установленного автора: {view.unattributedEvents}.</p>
      <p className="note">Нулевые значения не подтверждают безопасность остальных действий платформы.</p>
    </>}
  </section>;
}
