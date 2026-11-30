import { useEffect, useState } from 'react';
import { get, getToken } from '../api.ts';
import { contractDate, contractResponsibility, decodeFleetContract, type FleetContractView } from './fleetContractView.ts';

// The feature is absent by default. Only a valid, scoped server response can
// show the card; an unmounted/denied endpoint never advertises a contract.
export function FleetContractCard({ vehicleId }: { vehicleId: string }) {
  const [snapshot, setSnapshot] = useState<{ token: string; value: FleetContractView } | null>(null);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let generation = 0, disposed = false;
    const token = getToken();
    const invalidate = () => { generation++; setSnapshot(null); };
    const load = async () => {
      invalidate();
      const seq = generation;
      if (!token || getToken() !== token || document.visibilityState === 'hidden') return;
      try {
        const raw = await get<unknown>(`/api/fleet/vehicles/${encodeURIComponent(vehicleId)}/contract`);
        if (disposed || generation !== seq || token !== getToken() || document.visibilityState === 'hidden') return;
        const decoded = decodeFleetContract(raw, vehicleId);
        if (decoded) setSnapshot({ token, value: decoded });
      } catch {
        // No stale financial/legal data or unsupported UI on errors.
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') invalidate();
      else void load();
    };
    const onAuth = () => invalidate();
    const onOffline = () => invalidate();
    const onOnline = () => void load();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('traksos-auth-external-change', onAuth);
    window.addEventListener('traksos-auth-expired', onAuth);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    void load();
    return () => {
      disposed = true; generation++;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('traksos-auth-external-change', onAuth);
      window.removeEventListener('traksos-auth-expired', onAuth);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [vehicleId, refresh]);
  if (!snapshot || snapshot.token !== getToken() || snapshot.value.vehicleId !== vehicleId) return null;
  const data = snapshot.value;
  return <section className="card stack" aria-label="Аренда и лизинг">
    <b>Аренда и лизинг</b>
    <small className="note">Сведения на {contractDate(data.asOf)} (МСК)</small>
    {data.status === 'unavailable' && <p className="note">Подтверждённые сведения о договоре недоступны.</p>}
    {data.status === 'no_active_contract' && <>
      <p className="note">По доступному реестру действующий договор не найден. Это не подтверждает право собственности.</p>
      {data.nextStart && <div>Следующий подтверждённый срок начала: <b>{contractDate(data.nextStart)}</b></div>}
    </>}
    {data.status === 'active' && <>
      <div className="fleet-vehicle-spec">
        <div><span>Вид договора</span><b>{data.contract.kind === 'rental' ? 'Аренда' : 'Лизинг'}</b></div>
        <div><span>Начало</span><b>{contractDate(data.contract.startsOn)}</b></div>
        <div><span>Последний день действия</span><b>{contractDate(data.contract.lastContractDay)}</b></div>
        <div><span>Дней до прекращения действия</span><b>{data.contract.remainingDays}</b></div>
        <div><span>Ремонт</span><b>{contractResponsibility[data.contract.repair]}</b></div>
        <div><span>Техническое обслуживание</span><b>{contractResponsibility[data.contract.maintenance]}</b></div>
      </div>
      {data.calendar.reminderCandidate && <p className="note" role="status">Приближается окончание срока договора.</p>}
      <p className="note">Дата окончания не изменяет автоматически доступ к машине или обязательства сторон.</p>
    </>}
    <button type="button" className="btn ghost small" onClick={() => { setSnapshot(null); setRefresh(n => n + 1); }}>Обновить сведения</button>
  </section>;
}
