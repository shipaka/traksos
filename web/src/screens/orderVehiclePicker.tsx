import { useState } from 'react';

type GarageVehicle = { id: string; brand: string; model?: string | null; year?: number | string | null; plate?: string | null; vin?: string | null };
const clean = (value: unknown) => String(value ?? '').trim();
const normalize = (value: string) => value.toLocaleLowerCase('ru').replace(/ё/g, 'е');
function vehicleName(v: GarageVehicle) {
  return [v.brand, v.model, v.year, clean(v.plate) || 'без номера'].filter(Boolean).join(' ');
}

/** Search the already-authorized garage only; filtering must not change the selected vehicle. */
export function OrderVehiclePicker({ vehicles, value, onChange }: {
  vehicles: GarageVehicle[]; value: string; onChange: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const groups = new Map<string, GarageVehicle[]>();
  for (const v of vehicles) {
    const key = normalize(vehicleName(v));
    const group = groups.get(key);
    if (group) group.push(v); else groups.set(key, [v]);
  }
  const entries = vehicles.map(v => {
    const name = vehicleName(v);
    const vin = clean(v.vin);
    const duplicates = groups.get(normalize(name)) ?? [v];
    const vinSuffix = vin.slice(-6);
    const uniqueVin = vinSuffix && duplicates.filter(other => clean(other.vin).slice(-6) === vinSuffix).length === 1;
    const shortId = v.id.slice(-8);
    const uniqueId = duplicates.filter(other => other.id.slice(-8) === shortId).length === 1;
    const reference = uniqueVin ? 'VIN …' + vinSuffix : 'ID …' + (uniqueId ? shortId : v.id);
    const label = duplicates.length > 1 || !clean(v.plate) ? name + ' · ' + reference : name;
    return { v, label, search: normalize([label, v.plate, vin, v.id].filter(Boolean).join(' ')) };
  });
  const terms = normalize(query.trim()).split(/\s+/).filter(Boolean);
  const matches = entries.filter(entry => terms.every(term => entry.search.includes(term)));
  const matchingIds = new Set(matches.map(entry=>entry.v.id));
  const visible = entries.filter(entry => entry.v.id === value || matchingIds.has(entry.v.id));
  return <div className="stack" style={{gap:8}}>
    {vehicles.length > 1 && <label className="stack" style={{gap:4}}>
      <span className="note">Найти машину в гараже</span>
      <input type="search" className="field" aria-label="Поиск машины для заявки"
        placeholder="Марка, модель, год или номер" value={query} onChange={event=>setQuery(event.target.value)} />
    </label>}
    {terms.length > 0 && <span className="note" role="status">{matches.length
      ? 'Найдено машин: '+matches.length+' из '+vehicles.length
      : 'Машины по этому запросу не найдены.'} {value && !matchingIds.has(value) ? 'Текущая машина остаётся выбранной.' : ''}</span>}
    <select className="field" aria-label="Машина для заявки" value={value}
      onChange={event=>onChange(event.target.value)}>
      {value && !entries.some(entry=>entry.v.id===value) && <option value={value}>Ранее выбранная машина — требуется проверка</option>}
      {visible.map(({v,label})=><option key={v.id} value={v.id}>{label}</option>)}
      <option value="">Другая машина</option>
    </select>
    {entries.some(entry=>entry.v.id===value && !clean(entry.v.plate)) &&
      <span className="note">Без госномера: сверьте машину перед вызовом. VIN вводить необязательно.</span>}
  </div>;
}
