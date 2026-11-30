// Narrow public projection. Do not display raw evidence, identifiers, times or free text.
const labels = {
  availability: 'Подходящие исполнители временно недоступны',
  distance: 'Расстояние влияет на время ожидания',
  road_conditions: 'Дорожные условия влияют на время ожидания',
} as const;
type Reason = keyof typeof labels;
export type DelayNotice = { heading: string; details: string[]; note: string; validForMs?: number };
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
  if (row.trigger !== 'performer_reported' && row.trigger !== 'control_interval' && row.trigger !== 'search_constraints') return null;
  const phase = status === 'searching' ? 'search' :
    service !== 'consult' && ['accepted','en_route'].includes(status) ? 'arrival' : null;
  if (!phase || (row.trigger === 'performer_reported' && phase !== 'arrival')) return null;
  const advisory = row.advisory;
  if (!advisory || typeof advisory !== 'object' || Array.isArray(advisory) ||
      (advisory as Record<string, unknown>).phase !== phase) return null;
  if (row.trigger === 'search_constraints') {
    const a = advisory as Record<string, unknown>;
    if (phase !== 'search' || service === 'consult' || a.state !== 'confirmed' ||
        typeof row.validForMs !== 'number' || !Number.isSafeInteger(row.validForMs) ||
        row.validForMs <= 0 || row.validForMs > 900_000 ||
        !Array.isArray(a.reasons) || a.reasons.length < 1 || a.reasons.length > 2 ||
        !a.reasons.every(x => x === 'availability' || x === 'distance') ||
        new Set(a.reasons).size !== a.reasons.length) return null;
    return {
      heading: 'Ожидание исполнителя',
      details: a.reasons.map(x => x === 'availability'
        ? 'При отборе на этом этапе подходящие исполнители были недоступны.'
        : 'При отборе на этом этапе подходящие исполнители находились за пределами радиуса поиска.'),
      note: 'Данные относятся к текущему этапу поиска. Точное время прибытия не гарантируется.',
      validForMs: row.validForMs,
    };
  }
  const notice = orderDelayNotice(advisory);
  if (!notice) return null;
  return { ...notice, details: [
    row.trigger === 'performer_reported' ? 'Исполнитель сообщил о задержке.' :
      'Превышен контрольный интервал текущего этапа.',
    ...notice.details,
  ] };
}
