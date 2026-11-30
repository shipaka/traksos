import { bad } from '../http/router.ts';

const categories = ['http_server_error', 'auth_login_rejected', 'auth_sms_request_rejected'] as const;
type Category = typeof categories[number];

function single(query: URLSearchParams, name: string): string | null {
  const values = query.getAll(name);
  if (values.length > 1) throw bad('diagnostic_filter_invalid', 'Повторяющийся фильтр: ' + name);
  return values[0] ?? null;
}

function invalid(name: string): never {
  throw bad('diagnostic_filter_invalid', 'Некорректный фильтр: ' + name);
}

function timestamp(raw: string | null, name: string): string | null {
  if (raw === null) return null;
  // Accept ISO civil dates (UTC midnight) or explicitly zoned ISO timestamps.
  if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(raw)) invalid(name);
  const day = raw.slice(0, 10);
  const midnight = Date.parse(day + 'T00:00:00Z');
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day || day.startsWith('0000-')) invalid(name);
  const time = Date.parse(raw);
  if (!Number.isFinite(time) || (raw.length > 10 && Number(raw.slice(11, 13)) > 23)) invalid(name);
  return new Date(time).toISOString();
}

export function diagnosticFilters(query: URLSearchParams) {
  const rawStatus = single(query, 'status');
  const rawCategory = single(query, 'category');
  const rawLimit = single(query, 'limit');
  const requestId = single(query, 'requestId');
  const since = timestamp(single(query, 'since'), 'since');
  const until = timestamp(single(query, 'until'), 'until');

  if (rawStatus !== null && !/^[1-5][0-9]{2}$/.test(rawStatus)) invalid('status');
  if (rawCategory !== null && !categories.includes(rawCategory as Category)) invalid('category');
  if (rawLimit !== null && (!/^[1-9][0-9]{0,3}$/.test(rawLimit) || Number(rawLimit) > 1000)) invalid('limit');
  if (requestId !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) invalid('requestId');
  if (since !== null && until !== null && Date.parse(since) > Date.parse(until)) invalid('since/until');

  return {
    status: rawStatus === null ? null : Number(rawStatus),
    category: rawCategory as Category | null,
    since,
    until,
    requestId,
    limit: rawLimit === null ? 200 : Number(rawLimit),
  };
}
