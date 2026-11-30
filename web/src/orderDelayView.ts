// Narrow public projection. Do not display raw evidence, identifiers, times or free text.
const labels = {
  availability: 'Подходящие исполнители временно недоступны',
  distance: 'Расстояние влияет на время ожидания',
  road_conditions: 'Дорожные условия влияют на время ожидания',
} as const;
type Reason = keyof typeof labels;
export type DelayNotice = { heading: string; details: string[]; note: string };
export function orderDelayNotice(value: unknown): DelayNotice | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (row.phase !== 'search' && row.phase !== 'arrival') return null;
  if (row.state !== 'unknown' && row.state !== 'confirmed') return null;
  const heading = row.phase === 'search' ? 'Ожидание исполнителя' : 'Ожидание прибытия';
  const fallback = (): DelayNotice => ({
    heading, details: ['Подтверждённая причина ожидания пока неизвестна'],
    note: 'Точное время прибытия не гарантируется.',
  });
  if (row.state === 'unknown') return fallback();
  if (!Array.isArray(row.reasons) || !row.reasons.length || row.reasons.length > 3) return fallback();
  const valid = row.reasons.every((reason: unknown): reason is Reason =>
    typeof reason === 'string' && Object.hasOwn(labels, reason) &&
    !(row.phase === 'arrival' && reason === 'availability'));
  if (!valid) return fallback();
  return { heading, details: [...new Set(row.reasons as Reason[])].map(reason => labels[reason]),
    note: 'Это подтверждённые факторы ожидания, а не гарантия времени прибытия.' };
}

export function customerDelayNotice(value: unknown, status: string, service: string): DelayNotice | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (row.trigger !== 'performer_reported' && row.trigger !== 'control_interval') return null;
  const phase = status === 'searching' ? 'search' :
    service !== 'consult' && ['accepted','en_route'].includes(status) ? 'arrival' : null;
  if (!phase || (row.trigger === 'performer_reported' && phase !== 'arrival')) return null;
  const advisory = row.advisory;
  if (!advisory || typeof advisory !== 'object' || Array.isArray(advisory) ||
      (advisory as Record<string, unknown>).phase !== phase) return null;
  const notice = orderDelayNotice(advisory);
  if (!notice) return null;
  return { ...notice, details: [
    row.trigger === 'performer_reported' ? 'Исполнитель сообщил о задержке.' :
      'Превышен контрольный интервал текущего этапа.',
    ...notice.details,
  ] };
}
