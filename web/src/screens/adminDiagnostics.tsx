import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { get } from '../api.ts';
import { useMe } from '../ui.tsx';
import { AdminOperationIncidents } from './adminOperationIncidents.tsx';
import { diagnosticsQuery, diagnosticCsvCell, parseDiagnosticRows, diagnosticCategoryLabels, diagnosticsTimeZone, formatDiagnosticTime, type DiagnosticEntry, type DiagnosticFilters }
  from './adminDiagnosticsFilters20261124.ts';

type Result = { ownerId: string; filterKey: string; rows: DiagnosticEntry[]; fetchedAt: string };

export function AdminDiagnostics() {
  const { me } = useMe();
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [since, setSince] = useState('');
  const [until, setUntil] = useState('');
  const [requestId, setRequestId] = useState('');
  const [result, setResult] = useState<Result|null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [appliedKey,setAppliedKey]=useState('');
  const generation = useRef(0);
  const retryFocus = useRef(false);
  const submitButton = useRef<HTMLButtonElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const resultSummary = useRef<HTMLParagraphElement>(null);
  const filters: DiagnosticFilters = {category,status,since,until,requestId};
  const filterKey = JSON.stringify(filters);
  const loaded = !!result && result.filterKey === filterKey && result.ownerId === me?.id;
  const rows = loaded && result ? result.rows : [];
  const changed=!!appliedKey&&appliedKey!==filterKey;
  const visibleError=changed?'':error;

  useEffect(() => {
    // Admin journal entries must never linger on a different authenticated
    // account or accept a response from an old in-flight admin session.
    generation.current++;
    retryFocus.current=false;
    setResult(null);
    setLoading(false);
    setError('');setAppliedKey('');
    return () => { generation.current++; };
  }, [me?.id]);

  useLayoutEffect(() => {
    if (!retryFocus.current || loading) return;
    retryFocus.current=false;
    // If another control was deliberately focused while waiting, leave it alone.
    if (document.activeElement !== document.body && document.activeElement !== retryButton.current) return;
    const target = visibleError ? retryButton.current : loaded ? resultSummary.current : submitButton.current;
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'center',behavior:'instant'});
  }, [loading, loaded, visibleError]);

  const load = async (restoreRetryFocus = false) => {
    if (loading) return;
    retryFocus.current=restoreRetryFocus;
    const ticket = ++generation.current;
    const ownerId = me?.id;
    setError('');setAppliedKey(filterKey);
    let query: string;
    try {
      query = diagnosticsQuery(filters);
    } catch (reason) {
      setResult(null);
      setLoading(false);
      setError(reason instanceof Error ? reason.message : 'Проверьте фильтры');
      return;
    }
    setLoading(true);
    setResult(null);
    try {
      const payload = await get<unknown>('/api/admin/diagnostics?' + query);
      if (ticket !== generation.current || ownerId !== me?.id) return;
      const verified=parseDiagnosticRows(payload);
      setResult({ownerId:ownerId??'',filterKey,rows:verified,fetchedAt:new Date().toISOString()});
    } catch (reason) {
      if (ticket === generation.current && ownerId === me?.id)
        setError(reason instanceof Error ? reason.message : 'Не удалось загрузить журнал');
    } finally {
      if (ticket === generation.current) setLoading(false);
    }
  };
  const download = () => {
    if (!loaded || loading || !rows.length) return;
    const columns: (keyof DiagnosticEntry)[] = ['occurred_at','category','status','code','method','path','request_id'];
    const csv = [columns.join(','), ...rows.map(row =>
      columns.map(key => diagnosticCsvCell(row[key])).join(','))].join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');
    link.href=url; link.download='traksos-diagnostics.csv';
    document.body.appendChild(link);
    link.click(); link.remove();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  return <section className="stack">
    <details className="card"><summary>Инциденты операций</summary><AdminOperationIncidents /></details>
    <p className="note">Ошибки входа и сервера. Без паролей, SMS-кодов и номеров телефонов. Хранение — 30 дней, затем автоматическая очистка при обращении к журналу или записи нового события.</p>
    <form className="stack" onSubmit={event=>{event.preventDefault(); void load();}}>
    <p id="diagnostics-time-zone" className="note">Поля и журнал: местное время устройства ({diagnosticsTimeZone}). Время событий дополнительно содержит смещение от UTC.</p>
    <div className="grid2">
      <label><span id="diagnostics-category-label">Категория</span><select aria-labelledby="diagnostics-category-label" className="field" value={category} onChange={e => setCategory(e.target.value)}><option value="">Все</option>{Object.entries(diagnosticCategoryLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
      <label>HTTP-код<input className="field" type="number" min="400" max="599" value={status} onChange={e => setStatus(e.target.value)} /></label>
      <label>С<input className="field" type="datetime-local" aria-describedby="diagnostics-time-zone" value={since} onChange={e => setSince(e.target.value)} /></label>
      <label>По<input className="field" type="datetime-local" aria-describedby="diagnostics-time-zone" value={until} onChange={e => setUntil(e.target.value)} /></label>
    </div>
    <label>Код обращения<input className="field" value={requestId} onChange={e => setRequestId(e.target.value)} placeholder="UUID из сообщения об ошибке" /></label>
    <div className="row">
      <button ref={submitButton} type="submit" className="btn" disabled={loading}>{loading?'Загружаем…':'Показать ошибки'}</button>
      <button type="button" className="btn ghost" disabled={!loaded || loading || !rows.length} onClick={download}>Скачать CSV</button>
    </div>
    </form>
    {visibleError && <div className="banner warn" role="alert">{visibleError} <button ref={retryButton} type="button" className="btn ghost small" disabled={loading} onClick={()=>void load(true)}>Повторить запрос</button></div>}
    {!loaded && !loading && !visibleError && !changed && <p className="note">Выберите фильтры и нажмите «Показать ошибки».</p>}
    {changed&&<p className="note" role="status">Фильтры изменены. Обновите выдачу перед просмотром и выгрузкой.</p>}
    {loaded && <p ref={resultSummary} className="note" role="status" tabIndex={-1}>
      Записей: {rows.length}. Показаны максимум 1000 последних подходящих записей.
      Сверено с сервером: {formatDiagnosticTime(result!.fetchedAt)}.
    </p>}
    {loaded && !rows.length && <p className="empty">Для выбранных фильтров событий нет.</p>}
    {rows.map((row,i) => <div className="card" key={row.request_id+'-'+row.occurred_at+'-'+i}>
      <b>{row.status} · {row.code}</b>
      <span className="note">{formatDiagnosticTime(row.occurred_at)} · {diagnosticCategoryLabels[row.category]} · {row.method} {row.path}</span>
      <small>Код обращения: {row.request_id}</small>
    </div>)}
  </section>;
}
