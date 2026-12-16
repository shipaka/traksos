import { useState } from 'react';
import { useDestinationActionGuard } from './useDestinationActionGuard.ts';
import { destinationActions, externalNavigationProps, type DestinationPoint } from './destinationPoint.ts';

export type { DestinationPoint } from './destinationPoint.ts';

export function DestinationCard({ point, title = 'Точка назначения' }: {
  point: DestinationPoint;
  title?: string;
}) {
  const [notice, setNotice] = useState('');
  const destination = destinationActions(point);
  const begin = useDestinationActionGuard(destination ? JSON.stringify([title,destination.mapsUrl,destination.shareText]) : null,setNotice);
  if (!destination) return null;
  const { coordinates, name, address, mapsUrl, geoUrl, shareText } = destination;
  const copy = async (value: string, label: string, current = begin()) => {
    if (!current()) return;
    setNotice('');
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(value);
      if (current()) setNotice(label + ' скопированы.');
    } catch {
      if (!current()) return;
      setNotice('Автокопирование недоступно. Скопируйте данные вручную.');
      window.prompt('Скопируйте данные:', value);
    }
  };
  const share = async () => {
    const current = begin();
    if (!current()) return;
    setNotice('');
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text: shareText });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
      }
    }
    if (current()) await copy(shareText, 'Данные точки', current);
  };
  return <section className="stack" aria-label={title}>
    <b>{title}</b>
    {name && <span>{name}</span>}
    {address && <span className="note">{address}</span>}
    <span className="note">Широта, долгота · сохранённая точка (точность не подтверждена)</span>
    <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{coordinates}</strong>
    <div className="row" style={{ flexWrap: 'wrap' }}>
      <a className="btn ghost" {...externalNavigationProps(document.documentElement.classList.contains('traksos-native'))}
        href={mapsUrl}>Маршрут в Яндекс Картах</a>
      <a className="btn ghost" href={geoUrl}>Другой навигатор</a>
      <button className="btn ghost" type="button" onClick={()=>void copy(coordinates,'Координаты')}>Скопировать координаты</button>
      {address && <button className="btn ghost" type="button" onClick={()=>void copy(address,'Данные адреса')}>Скопировать адрес</button>}
      <button className="btn ghost" type="button" onClick={()=>void share()}>Поделиться точкой</button>
    </div>
    {notice && <span role="status" className="note">{notice}</span>}
    <span className="note">Если другой навигатор не открылся, используйте Яндекс Карты или скопируйте координаты. Для промзон и закрытых объектов ориентируйтесь на точку, а не на ближайший почтовый адрес.</span>
  </section>;
}
