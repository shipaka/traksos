import { useEffect, useState } from 'react';
import { api, onEvent } from './api.ts';

/** Availability is public, not a permission grant. Unknown/error must never
 * be displayed as open. All order/history APIs remain independently guarded. */
export function useShopAvailability(active = true): boolean | null {
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    if (!active) { setAvailable(null); return; }
    let current: AbortController | null = null;
    const refresh = () => {
      current?.abort();
      const request = new AbortController();
      current = request;
      setAvailable(null);
      void api<{enabled:boolean}>('GET', '/api/public/shop-availability', undefined, {signal:request.signal})
        .then(value => {
          if (!request.signal.aborted) setAvailable(typeof value?.enabled === 'boolean' ? value.enabled : null);
        })
        .catch(() => { if (!request.signal.aborted) setAvailable(null); });
    };
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    const off = onEvent(event => { if (event.type === 'shop') refresh(); });
    return () => {
      current?.abort();
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      off();
    };
  }, [active]);
  return active ? available : null;
}

export function shopAvailabilityText(available: boolean | null): string {
  return available === true ? 'Каталог открыт' : available === false ? 'Магазин закрыт · история покупок доступна после входа' : 'Доступность каталога уточняется';
}
export function shopAvailabilityShort(available: boolean | null): string {
  return available === true ? 'открыт' : available === false ? 'закрыт' : 'статус неизвестен';
}
