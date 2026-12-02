import { useEffect, useRef, useState } from 'react';
import { ApiError, get, getToken } from '../api.ts';
import { decodeFeatureReview, featureReviewCanApply, featureReviewPeriodLabel, FEATURE_REVIEW_LABELS, type FeatureReviewView } from './featureUsageReviewView.ts';

export interface FeatureReviewCapability {
  // Only from a live parent authorization check, never from localStorage
  // or role-name inference. Change scopeKey on session/permission revision.
  scopeKey: string;
  sessionToken: string;
}
export function FeatureUsageReviewPanel({ capability }: { capability?: FeatureReviewCapability | null }) {
  if (!capability?.scopeKey || !capability.sessionToken || capability.sessionToken !== getToken()) return null;
  return <BoundFeatureReview key={capability.scopeKey} capability={capability}/>;
}
type State = { kind: 'idle' | 'loading' | 'unavailable' | 'denied' | 'limited' | 'error' } |
  { kind: 'report'; report: FeatureReviewView };

function BoundFeatureReview({ capability }: { capability: FeatureReviewCapability }) {
  const [state, setState] = useState<State>({ kind: 'idle' });
  const initialToken = useRef(capability.sessionToken);
  const generation = useRef(0);
  const busy = useRef(false);
  const invalidSession = useRef(false);
  const [foreground, setForeground] = useState(() => document.visibilityState === 'visible' && navigator.onLine);
  useEffect(() => {
    const clear = () => {
      generation.current++;
      busy.current = false;
      setState({ kind: 'idle' });
      setForeground(document.visibilityState === 'visible' && navigator.onLine);
    };
    const auth = () => {
      invalidSession.current = true;
      clear();
    };
    const connection = (event: Event) => {
      if ((event as CustomEvent<{online?: boolean}>).detail?.online === false) {
        clear();
        setForeground(false);
      }
    };
    document.addEventListener('visibilitychange', clear);
    window.addEventListener('offline', clear);
    window.addEventListener('online', clear);
    window.addEventListener('pagehide', clear);
    window.addEventListener('pageshow', clear);
    window.addEventListener('traksos-auth-external-change', auth);
    window.addEventListener('traksos-auth-expired', auth);
    window.addEventListener('traksos-connection', connection);
    return () => {
      generation.current++;
      busy.current = false;
      document.removeEventListener('visibilitychange', clear);
      window.removeEventListener('offline', clear);
      window.removeEventListener('online', clear);
      window.removeEventListener('pagehide', clear);
      window.removeEventListener('pageshow', clear);
      window.removeEventListener('traksos-auth-external-change', auth);
      window.removeEventListener('traksos-auth-expired', auth);
      window.removeEventListener('traksos-connection', connection);
    };
  }, []);
  const allowed = () => !invalidSession.current && initialToken.current === capability.sessionToken && capability.sessionToken === getToken() &&
    document.visibilityState === 'visible' && navigator.onLine;
  const refresh = async () => {
    if (busy.current || !allowed()) return;
    busy.current = true;
    setForeground(true);
    const requestGeneration = ++generation.current;
    const requestToken = getToken();
    setState({ kind: 'loading' });
    const applicable = () => !invalidSession.current && featureReviewCanApply({
      requestGeneration, currentGeneration: generation.current, requestToken, currentToken: getToken(),
      foreground: document.visibilityState === 'visible', online: navigator.onLine,
    });
    try {
      const result = await get<unknown>('/api/admin/analytics/feature-review');
      if (!applicable()) return;
      const decoded = decodeFeatureReview(result);
      setState(decoded.status === 'unavailable' ? { kind: 'unavailable' } : { kind: 'report', report: decoded });
    } catch (error) {
      if (!applicable()) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        invalidSession.current = true;
        setState({ kind: 'denied' });
      } else if (error instanceof ApiError && error.status === 404) setState({ kind: 'unavailable' });
      else if (error instanceof ApiError && error.status === 429) setState({ kind: 'limited' });
      else setState({ kind: 'error' });
    } finally {
      if (requestGeneration === generation.current) busy.current = false;
    }
  };
  if (initialToken.current !== capability.sessionToken || capability.sessionToken !== getToken()) return null;
  if (invalidSession.current && state.kind !== 'denied') return null;
  const report = foreground && allowed() && state.kind === 'report' ? state.report : null;
  return <section className="card stack" aria-label="Использование функций">
    <b>Использование функций</b>
    <p className="note">Рекомендации для изучения интерфейса. Они не означают, что функцию можно отключить. Данные о малых группах не показываются.</p>
    <button className="btn ghost" type="button" onClick={() => void refresh()}
      disabled={state.kind === 'loading' || invalidSession.current || !allowed()}>
      {state.kind === 'loading' ? 'Загрузка…' : 'Получить опубликованный отчёт'}
    </button>
    <div role="status" aria-live="polite">
      {!foreground && <p className="note">Отчёт очищен. Вернитесь в раздел и запросите его снова при наличии связи.</p>}
      {foreground && state.kind === 'unavailable' && <p className="note">Опубликованный отчёт недоступен.</p>}
      {foreground && state.kind === 'denied' && <p className="note">Доступ не подтверждён. Откройте раздел заново.</p>}
      {foreground && state.kind === 'limited' && <p className="note">Лимит запросов. Повторите позже.</p>}
      {foreground && state.kind === 'error' && <p className="note">Не удалось получить подтверждённый отчёт.</p>}
    </div>
    {report && <div className="stack">
      <div className="note">Период: {featureReviewPeriodLabel(report.current)}</div>
      <div className="note">Сравнение: {featureReviewPeriodLabel(report.reference)}</div>
      {report.status === 'no_visible_groups' ? <div className="empty">Нет групп, разрешённых к показу. Это не означает отсутствие использования.</div> :
        report.rows.map(row => <div className="card" key={JSON.stringify([row.feature, row.role])}>
          <b>{row.feature}</b>
          <div className="note">Роль: {row.role}</div>
          <div>{FEATURE_REVIEW_LABELS[row.recommendation]}</div>
        </div>)}
    </div>}
  </section>;
}
