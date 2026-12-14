import React, { useEffect, useRef, useState } from 'react';
import { API_URL } from '../api.ts';
import './publicTechBase.css';

type Summary = { id: string; version: string; title: string; system: string; codes: string[] };
type Card = Summary & {
  applicability: string; description: string; location: string; firstChecks: string;
  diagram: string[]; illustrationLabel: string;
};

async function readPublic<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(API_URL + path, { signal, credentials: 'omit', cache: 'no-store' });
  if (!response.ok) throw new Error('Public TechBase unavailable');
  return response.json();
}

export function PublicTechBase() {
  const [input, setInput] = useState('');
  const [query, setQuery] = useState({ value: '' });
  const [list, setList] = useState<Summary[] | null>(null);
  const [listError, setListError] = useState(false);
  const [selected, setSelected] = useState<Summary | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [cardError, setCardError] = useState(false);
  const detailTitle = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const abort = new AbortController();
    void readPublic<{ cards: Summary[] }>('/api/public/techbase?q=' + encodeURIComponent(query.value), abort.signal)
      .then(result => { if (!abort.signal.aborted) setList(result.cards); })
      .catch(() => { if (!abort.signal.aborted) setListError(true); });
    return () => abort.abort();
  }, [query]);

  useEffect(() => {
    if (!selected) return;
    const abort = new AbortController();
    const path = '/api/public/techbase/materials/' + encodeURIComponent(selected.id) + '/' + encodeURIComponent(selected.version);
    void readPublic<Card>(path, abort.signal)
      .then(result => { if (!abort.signal.aborted) setCard(result); })
      .catch(() => { if (!abort.signal.aborted) setCardError(true); });
    return () => abort.abort();
  }, [selected]);

  useEffect(() => { if (card) detailTitle.current?.focus(); }, [card]);

  function search(value: string) {
    setSelected(null); setCard(null); setList(null); setListError(false); setQuery({ value: value.trim() });
  }

  return <section className="card public-techbase" aria-labelledby="public-techbase-title">
    <a href="#/">На главную</a>
    <h1 id="public-techbase-title">ТехБаза TrakSOS</h1>
    <p>Открытые карточки пилота можно читать без аккаунта. Рабочие материалы и заявки доступны отдельно.</p>
    <form className="public-techbase-search" onSubmit={event => { event.preventDefault(); search(input); }}>
      <label htmlFor="public-techbase-query">Марка, модель или код ошибки</label>
      <input id="public-techbase-query" type="search" maxLength={100} value={input} onChange={event => setInput(event.target.value)} />
      <button className="btn" type="submit">Найти</button>
    </form>
    {listError ? <p role="alert">Не удалось открыть список. Повторите поиск.</p>
      : !list ? <p role="status">Загружаем карточки…</p>
      : list.length === 0 ? <p role="status">В открытом разделе пока нет карточек по этому запросу.</p>
      : <ul>{list.map(item => <li key={item.id + ':' + item.version}>
        <button className="btn ghost" type="button" onClick={() => { setCard(null); setCardError(false); setSelected({ ...item }); }}>{item.title}</button>
      </li>)}</ul>}
    {selected && (cardError ? <p role="alert">Не удалось открыть именно эту версию карточки. Попробуйте ещё раз.</p>
      : !card ? <p role="status">Открываем карточку…</p>
      : <article className="public-techbase-detail" aria-labelledby="public-techbase-card-title">
        <h2 id="public-techbase-card-title" ref={detailTitle} tabIndex={-1}>{card.title}</h2>
        <p>{card.system} · {card.version}</p>
        <p>{card.applicability}</p>
        <section><h3>{card.codes.length ? 'Что означает код' : 'Что это за узел'}</h3><p>{card.description}</p></section>
        <section><h3>Где находится</h3><p>{card.location}</p></section>
        <section><h3>Что проверить сначала</h3><p>{card.firstChecks}</p></section>
        <figure className="public-techbase-flow">
          <figcaption><strong>TrakSOS · карта связи</strong><span>{card.illustrationLabel}</span></figcaption>
          <ol>{card.diagram.map(step => <li key={step}>{step}</li>)}</ol>
        </figure>
      </article>)}
  </section>;
}
