import { useEffect, useRef, useState, type FormEvent } from 'react';
import { get, getSessionEpoch, getToken } from '../api.ts';

type Candidate = {
  partId: string; article: string; brand: string | null; description: string | null;
};
type SupplierOffer = {
  partId: string; warehouseId: string; warehouse: string | null; supplierPrice: string;
  currency: string | null; quantity: string | null; packageSize: string | null;
  unit: string | null; supplierDeliveryAt: string | null;
};

const PATH = '/api/admin/shop/supplier/autokontinent';
function errorMessage(error: unknown) {
  if (error && typeof error === 'object') {
    const { status, code } = error as { status?: unknown; code?: unknown };
    if (status === 401 || status === 403) return 'Нет доступа. Войдите в кабинет администратора.';
    if (status === 404 || code === 'autokontinent_not_configured') return 'Проверка Автоконтинента на этом сервере ещё не настроена.';
    if (code === 'autokontinent_authentication') return 'Автоконтинент не подтвердил авторизацию. Проверьте настройку подключения.';
    if (code === 'autokontinent_busy') return 'Сервис занят. Повторите проверку чуть позже.';
    if (code === 'bad_article') return 'Проверьте артикул.';
  }
  return 'Не удалось получить данные поставщика. Повторите проверку.';
}

export function AutokontinentAdmin() {
  const [article, setArticle] = useState('');
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [selected, setSelected] = useState<Candidate | null>(null);
  const [offers, setOffers] = useState<SupplierOffer[] | null>(null);
  const [busy, setBusy] = useState<'parts' | 'offers' | null>(null);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);

  function cancel() {
    pending.current?.abort();
    pending.current = null;
  }

  useEffect(() => {
    const reset = () => {
      cancel(); setArticle(''); setCandidates(null); setSelected(null); setOffers(null); setBusy(null); setError('');
    };
    window.addEventListener('traksos-auth-session-change', reset);
    return () => { window.removeEventListener('traksos-auth-session-change', reset); cancel(); };
  }, []);

  function start<T>(kind: 'parts' | 'offers', path: string, receive: (result: T) => void) {
    cancel(); setError('');
    const token = getToken(), epoch = getSessionEpoch();
    if (!token) { setBusy(null); setError('Нет доступа. Войдите в кабинет администратора.'); return; }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(kind);
    const current = () => pending.current === controller && getSessionEpoch() === epoch && getToken() === token;
    void get<T>(path, { signal: controller.signal }).then(result => {
      if (current()) receive(result);
    }).catch(cause => {
      if (current()) setError(errorMessage(cause));
    }).finally(() => {
      if (current()) { pending.current = null; setBusy(null); }
    });
  }

  function search(event: FormEvent) {
    event.preventDefault();
    const query = article.trim();
    if (!query) return;
    setCandidates(null); setSelected(null); setOffers(null);
    start<{ candidates: Candidate[] }>('parts', PATH + '/parts?article=' + encodeURIComponent(query),
      result => setCandidates(result.candidates));
  }

  function loadOffers(candidate: Candidate) {
    setSelected(candidate); setOffers(null);
    start<{ partId: string; offers: SupplierOffer[] }>('offers',
      PATH + '/parts/' + encodeURIComponent(candidate.partId) + '/offers', result => {
        if (result.partId !== candidate.partId) setError('Поставщик вернул данные не по выбранной карточке.');
        else setOffers(result.offers);
      });
  }

  return <section className="card stack" aria-labelledby="ak-admin-title" style={{ overflowWrap: 'anywhere' }}>
    <h2 id="ak-admin-title">Автоконтинент: поиск и остатки</h2>
    <p className="note">Только для администратора. Здесь закупочные цены. Поиск ничего не добавляет в корзину и не создаёт заказ.</p>
    <form className="stack" onSubmit={search}>
      <label className="stack">
        Артикул Автоконтинента
        <input className="field" value={article} maxLength={100} autoComplete="off" onChange={event => {
          cancel(); setArticle(event.target.value); setCandidates(null); setSelected(null); setOffers(null); setBusy(null); setError('');
        }} />
      </label>
      <button className="btn small" disabled={busy === 'parts' || !article.trim()}>Найти карточки</button>
    </form>
    {busy && <p className="note" role="status">{busy === 'parts' ? 'Ищем карточки…' : 'Проверяем предложения по складам…'}</p>}
    {error && <p className="banner warn" role="alert">{error}</p>}
    {candidates && (candidates.length ? <div className="stack">
      <b>Выберите нужную карточку</b>
      {candidates.map((candidate, index) => <button key={candidate.partId + ':' + index} type="button"
        className="btn ghost small" aria-pressed={selected?.partId === candidate.partId} onClick={() => loadOffers(candidate)}>
        {candidate.brand ?? 'Бренд не указан'} · {candidate.article} · {candidate.description ?? 'Без описания'} · №{candidate.partId}
      </button>)}
    </div> : <p className="empty" role="status">Карточек по этому артикулу нет.</p>)}
    {selected && <div className="stack" aria-label="Предложения выбранной карточки">
      <b>Предложения: {selected.brand ?? 'Бренд не указан'} · {selected.article} · №{selected.partId}</b>
      {offers && (offers.length ? <>
        <p className="note">Срок поставщика не является обещанием доставки клиенту.</p>
        {offers.map((offer, index) => <div className="card stack" key={offer.warehouseId + ':' + index}>
          <b>{offer.warehouse ?? 'Склад №' + offer.warehouseId}</b>
          <span>Закупочная цена: {offer.supplierPrice} {offer.currency ?? 'валюта не указана'}</span>
          <span>Остаток: {offer.quantity ?? 'не указан'} {offer.unit ?? ''}</span>
          {offer.packageSize && <span>Кратность: {offer.packageSize}</span>}
          <span>Дата поставщика: {offer.supplierDeliveryAt ?? 'не указана'}</span>
        </div>)}
      </> : <p className="empty" role="status">По этой карточке складских предложений нет.</p>)}
    </div>}
  </section>;
}
