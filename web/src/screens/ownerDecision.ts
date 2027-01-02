import {useEffect, useRef, useState} from 'react';
import {ApiError, getSessionEpoch, post} from '../api.ts';
import {useToast} from '../ui.tsx';
import {reportApiError} from './offers.tsx';

// Keep this in the session-scoped page. A WebSocket read may unmount the
// approval card before its POST returns. A lost response only warrants a GET.
export function useOwnerDecision(reload: () => Promise<void>) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function decide(id: string, approve: boolean, reason?: string) {
    if (locked.current || !mounted.current) return;
    locked.current = true;
    setBusy(true);
    const epoch = getSessionEpoch();
    const current = () => mounted.current && getSessionEpoch() === epoch;
    let message = 'Ответ не получен. Проверяем состояние заявки.';
    try {
      const result = await post('/api/orders/' + encodeURIComponent(id) + '/owner-decision',
        {approve, reason: approve ? undefined : reason?.trim() || undefined});
      if (result?.id === id && result.you === 'client') {
        if (approve && ['searching', 'accepted', 'no_performer'].includes(result.status))
          message = 'Заявка согласована. Проверьте её текущий статус.';
        if (!approve && result.status === 'cancelled') message = 'Заявка отклонена.';
      }
    } catch (e) {
      if (!current()) return;
      reportApiError(e);
      if (e instanceof ApiError && e.status >= 400 && e.status < 500)
        message = e.code === 'bad_status' ? 'Заявка уже изменилась. Проверяем статус.' : e.message;
    } finally {
      try {
        if (current()) {
          toast(message);
          await reload();
        }
      } finally {
        locked.current = false;
        if (current()) setBusy(false);
      }
    }
  }
  return {busy, decide};
}
