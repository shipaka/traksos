import React, { useEffect, useRef, useState } from 'react';
import { API_URL } from '../api.ts';
import './publicTechBase.css';
import { renderPublicActrosPlacement } from './publicActrosPlacement.tsx';
import { TechFigureZoom } from './techFigureZoom.tsx';
import { openedTechBaseReference,useTechBaseRecent } from './techBaseRecent.ts';

type Summary = { id: string; version: string; title: string; make: string | null; models: string[]; system: string; codes: string[]; yearFrom?:number; yearTo?:number };
type Card = Summary & {
  applicability: string; description: string; location: string; firstChecks: string;
  diagram: string[]; illustrationLabel: string; placementSketch?: unknown;
};

function publicYearNote(item:Summary):string {
  const from=typeof item.yearFrom==='number'&&Number.isInteger(item.yearFrom)?item.yearFrom:undefined;
  const to=typeof item.yearTo==='number'&&Number.isInteger(item.yearTo)?item.yearTo:undefined;
  if(from!==undefined&&to!==undefined&&from<=to)
    return (from===to?'Год: '+from:'Годы: '+from+'–'+to)+' · сверить комплектацию';
  if(from!==undefined&&to===undefined)return 'С '+from+'; верхняя граница не подтверждена. Сверьте исполнение.';
  if(from===undefined&&to!==undefined)return 'До '+to+'; нижняя граница не подтверждена. Сверьте исполнение.';
  return 'Диапазон лет не подтверждён. Сверьте исполнение.';
}

type SystemSection = { label: string; items: Summary[] };
type VehicleSection = { key: string; label: string; systems: SystemSection[] };

function groupPublicResults(cards: readonly Summary[]): VehicleSection[] {
  const vehicles = new Map<string, VehicleSection>();
  for (const item of cards) {
    // Do not infer a model, system or block from the title or the illustration.
    const make = item.make?.trim();
    const models = item.models.map(model => model.trim()).filter(Boolean);
    const key = JSON.stringify([make || '', ...models]);
    let vehicle = vehicles.get(key);
    if (!vehicle) {
      vehicle = { key, label: [make, models.join(' / ')].filter(Boolean).join(' · ') || 'Модель не указана', systems: [] };
      vehicles.set(key, vehicle);
    }
    const label = item.system.trim() || 'Раздел не указан';
    let system = vehicle.systems.find(section => section.label === label);
    if (!system) {
      system = { label, items: [] };
      vehicle.systems.push(system);
    }
    system.items.push(item);
  }
  return [...vehicles.values()];
}

async function readPublic<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(API_URL + path, { signal, credentials: 'omit', cache: 'no-store' });
  if (!response.ok) throw new Error('Public TechBase unavailable');
  return response.json();
}

export function PublicTechBase() {
  const [input, setInput] = useState('');
  const [query, setQuery] = useState({ value: '' });
  const [list, setList] = useState<Summary[] | null>(null);
  const [catalog,setCatalog]=useState<Summary[]>([]);
  const recent = useTechBaseRecent('public');
  const recentCards = recent.flatMap(ref=>catalog.filter(item=>item.id===ref.id&&item.version===ref.version));
  const [listError, setListError] = useState(false);
  const [selected, setSelected] = useState<Summary | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [cardError, setCardError] = useState(false);
  const placementGraphic = renderPublicActrosPlacement(card?.placementSketch);
  const [vehicleKey, setVehicleKey] = useState('');
  const [systemLabel, setSystemLabel] = useState('');
  const detailTitle = useRef<HTMLHeadingElement>(null);
  const lastResult = useRef<HTMLButtonElement | null>(null);
  const cardFocusSource = useRef<HTMLButtonElement | null>(null);

  const vehicles = list ? groupPublicResults(list) : [];
  const vehicle = vehicles.find(item => item.key === vehicleKey);
  const systemOptions = vehicle?.systems ?? [];
  const visibleVehicles = vehicle ? [vehicle] : vehicles;
  const resultCount = visibleVehicles.reduce((n, entry) => n + entry.systems
    .filter(system => !systemLabel || systemLabel === system.label)
    .reduce((count, system) => count + system.items.length, 0), 0);

  useEffect(() => {
    const abort = new AbortController();
    void readPublic<{ cards: Summary[] }>('/api/public/techbase?q=' + encodeURIComponent(query.value), abort.signal)
      .then(result => { if (!abort.signal.aborted) {setList(result.cards);if(!query.value)setCatalog(result.cards);} })
      .catch(() => { if (!abort.signal.aborted) setListError(true); });
    return () => abort.abort();
  }, [query]);

  useEffect(() => {
    if (!selected) return;
    const abort = new AbortController();
    const path = '/api/public/techbase/materials/' + encodeURIComponent(selected.id) + '/' + encodeURIComponent(selected.version);
    void readPublic<Card>(path, abort.signal)
      .then(result => {
        if (abort.signal.aborted) return;
        if (!result || result.id !== selected.id || result.version !== selected.version) throw new Error('Public material revision mismatch');
        setCard(result);
        openedTechBaseReference('public','public',result);
      })
      .catch(() => { if (!abort.signal.aborted) setCardError(true); });
    return () => abort.abort();
  }, [selected]);

  useEffect(() => {
    const cancelFocus = (event: FocusEvent) => {
      const source=cardFocusSource.current;
      if(source&&event.target!==source&&event.target!==document.body)cardFocusSource.current=null;
    };
    document.addEventListener('focusin',cancelFocus);
    return ()=>document.removeEventListener('focusin',cancelFocus);
  },[]);
  useEffect(() => {
    if(!card)return;
    const source=cardFocusSource.current;
    cardFocusSource.current=null;
    if(source&&(document.activeElement===source||document.activeElement===document.body))detailTitle.current?.focus();
  }, [card]);

  function closeCard(restoreFocus = false) {
    const button = lastResult.current;
    cardFocusSource.current=null;
    setSelected(null); setCard(null); setCardError(false);
    if (restoreFocus && button) requestAnimationFrame(() => {
      if (!button.isConnected) return;
      const system = button.closest('details');
      if (system && !system.open) system.querySelector('summary')?.focus();
      else button.focus();
    });
  }

  function openCard(item:Summary,button:HTMLButtonElement) {
    lastResult.current=button;
    cardFocusSource.current=button;
    setCard(null);setCardError(false);setSelected({...item});
  }

  function search(value: string) {
    closeCard(); setVehicleKey(''); setSystemLabel(''); setList(null);
    setListError(false); setQuery({ value: value.trim() });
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
    {!!recentCards.length&&<section aria-label="Недавно открывали" className="public-techbase-system">
      <h2>Недавно открывали</h2>
      <ul>{recentCards.map(item=><li key={item.id+'-'+item.version}>
        <button type="button" className="btn ghost" aria-label={'Повторно открыть: '+item.title}
          onClick={event=>openCard(item,event.currentTarget)}>{item.title}<br/><small>{[item.make,...item.models,item.system].filter(Boolean).join(' · ')}</small></button>
        <small className="note" style={{display:'block',marginTop:'.2rem'}}>{publicYearNote(item)}</small>
      </li>)}</ul>
    </section>}
    {listError ? <p role="alert">Не удалось открыть список. Повторите поиск.</p>
      : !list ? <p role="status">Загружаем карточки…</p>
      : list.length === 0 ? <p role="status">В открытом разделе пока нет карточек по этому запросу.</p>
      : <div className="public-techbase-index" aria-labelledby="public-techbase-results">
        <div className="public-techbase-facets">
          <label>Марка и модель
            <select value={vehicleKey} onChange={event => {
              closeCard(); setVehicleKey(event.target.value); setSystemLabel('');
            }}>
              <option value="">Все машины</option>
              {vehicles.map(entry => <option key={entry.key} value={entry.key}>{entry.label}</option>)}
            </select>
          </label>
          <label>Система
            <select value={systemLabel} disabled={!vehicle} onChange={event => {
              closeCard(); setSystemLabel(event.target.value);
            }}>
              <option value="">{vehicle ? 'Все системы' : 'Сначала выберите машину'}</option>
              {systemOptions.map(system => <option key={system.label} value={system.label}>{system.label}</option>)}
            </select>
          </label>
        </div>
        <h2 id="public-techbase-results">Найдено материалов: {resultCount}</h2>
        {visibleVehicles.map(entry => {
          const systems = entry.systems.filter(system => !systemLabel || systemLabel === system.label);
          return <section className="public-techbase-vehicle" key={entry.key}>
            <h3>{entry.label}</h3>
            {systems.map(system => <details className="public-techbase-system" key={system.label}
              open={visibleVehicles.length === 1 && systems.length === 1}>
              <summary>{system.label} <span>({system.items.length})</span></summary>
              <ul>{system.items.map(item => <li key={item.id + ':' + item.version}>
                <button className="btn ghost" type="button"
                  aria-expanded={selected?.id === item.id && selected?.version === item.version}
                  onClick={event=>openCard(item,event.currentTarget)}>{item.title}</button>
                <small className="note" style={{display:'block',marginTop:'.2rem'}}>{publicYearNote(item)}</small>
              </li>)}</ul>
            </details>)}
          </section>;
        })}
      </div>}
    {selected && <button className="btn ghost public-techbase-back" type="button" onClick={() => closeCard(true)}>К списку материалов</button>}
    {selected && (cardError ? <div className="stack"><p role="alert">Не удалось открыть именно эту версию карточки. Попробуйте ещё раз.</p><button className="btn ghost" type="button" onClick={e=>{cardFocusSource.current=e.currentTarget;setCardError(false);setCard(null);setSelected({...selected});}}>Повторить открытие</button></div>
      : !card ? <p role="status">Открываем карточку…</p>
      : <article className="public-techbase-detail" aria-labelledby="public-techbase-card-title">
        <h2 id="public-techbase-card-title" ref={detailTitle} tabIndex={-1}>{card.title}</h2>
        <p>{card.system} · {card.version}</p>
        <p>{card.applicability}</p>
        <section><h3>{card.codes.length ? 'Что означает код' : 'Что это за узел'}</h3><p>{card.description}</p></section>
        <section><h3>Где находится</h3><p>{card.location}</p></section>
        <section><h3>Что проверить сначала</h3><p>{card.firstChecks}</p></section>
        <figure className="public-techbase-flow">
          <figcaption><strong>{placementGraphic ? 'TrakSOS · ориентиры расположения' : 'TrakSOS · карта связи'}</strong><span>{card.illustrationLabel}</span></figcaption>
          {placementGraphic && <div className="public-techbase-placement" data-public-placement={typeof card.placementSketch==='string'?card.placementSketch:undefined}><TechFigureZoom>{placementGraphic}</TechFigureZoom></div>}
          <ol>{card.diagram.map(step => <li key={step}>{step}</li>)}</ol>
        </figure>
      </article>)}
  </section>;
}
