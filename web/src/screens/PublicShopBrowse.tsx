import { useEffect, useState } from 'react';
import { API_URL } from '../api.ts';

type Product = { name: string; brand: string | null; article: string | null; category: string; retailPrice: number };
type Catalogue = { available: boolean; items: Product[] };
const retail = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB' });

export function PublicShopBrowse() {
  const [term, setTerm] = useState('');
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<Catalogue | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    setError(false);
    void fetch(API_URL + '/api/public/shop?q=' + encodeURIComponent(query), {
      signal: controller.signal, credentials: 'omit', cache: 'no-store',
    }).then(response => {
      if (!response.ok) throw new Error('catalogue');
      return response.json() as Promise<Catalogue>;
    }).then(value => {
      if (!controller.signal.aborted) setResult(value);
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [query, retry]);

  return <main className="track-shop-home stack" style={{ overflowWrap: 'anywhere', paddingBottom: 24 }}>
    <h1>Магазин запчастей TrakSOS</h1>
    <p>Пока только просмотр. Заказы и оплата недоступны.</p>
    {error ? <div role="status">Не удалось загрузить каталог. <button className="btn small" onClick={() => setRetry(n => n + 1)}>Повторить</button></div>
      : result?.available === false ? <p role="status">Витрина пока закрыта.</p>
      : <>
        <form className="stack" onSubmit={event => {event.preventDefault(); setQuery(term.trim());}}>
          <label htmlFor="public-shop-query">Название, марка детали или артикул</label>
          <input className="field" id="public-shop-query" value={term} maxLength={100} onChange={event => setTerm(event.target.value)} />
          <button type="submit" className="btn small" style={{alignSelf:'flex-start', background:'#ffaf37', color:'#19130a', borderColor:'#ffaf37'}}>Найти</button>
        </form>
        {!result ? <p role="status">Загружаем каталог…</p> : result.items.length === 0 ?
          <p role="status">Ничего не найдено.</p> :
          <section aria-label="Запчасти" style={{ display:'grid', gap:12, maxWidth:1080, gridTemplateColumns:'repeat(auto-fill, minmax(min(100%, 260px), 1fr))' }}>
            {result.items.map((p, index) => <article key={index} className="card stack" style={{minWidth:0}}>
              <div className="public-shop-photo-placeholder" style={{ boxSizing: 'border-box', height: 'clamp(112px, 30vw, 168px)', minHeight: 112, maxHeight: 168, aspectRatio: 'auto', flex: 'none', padding: 8, display: 'grid', placeItems: 'center', border: '1px solid currentColor', borderRadius: 8, fontSize: '0.875rem' }}>
                Фото пока нет
              </div>
              <span className="note">{p.category}</span>
              <b>{p.name}</b>
              <span>{[p.brand, p.article].filter(Boolean).join(' · ')}</span>
              <span>Цена для клиента: <b>{retail.format(p.retailPrice / 100)}</b></span>
            </article>)}
          </section>}
      </>}
  </main>;
}
