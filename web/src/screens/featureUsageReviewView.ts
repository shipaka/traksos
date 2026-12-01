type Dates = { start: string; end: string };
export type FeatureRecommendation = 'review_candidate' | 'seasonal_or_recent_change' | 'not_low';
export interface FeatureReviewRow {
  feature: string;
  role: string;
  recommendation: FeatureRecommendation;
}
export interface FeatureReviewView {
  methodology: 'feature-review-v1';
  releaseId: string;
  current: Dates;
  reference: Dates;
  status: 'visible_groups' | 'no_visible_groups';
  rows: FeatureReviewRow[];
}
export type FeatureReviewResponse = FeatureReviewView | { status: 'unavailable' };
const day = 86400000;
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid report');
  return value as Record<string, unknown>;
}
function exact(value: Record<string, unknown>, keys: readonly string[]) {
  if (Object.keys(value).length !== keys.length || keys.some(k => !Object.prototype.hasOwnProperty.call(value, k))) {
    throw new Error('unexpected report fields');
  }
}
function identifier(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_.:-]{1,80}$/.test(value)) throw new Error('invalid report identifier');
  return value;
}
function date(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('invalid report date');
  const ms = Date.parse(value + 'T00:00:00.000Z');
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value) throw new Error('invalid report date');
  return value;
}
function period(value: unknown): Dates {
  const v = object(value); exact(v, ['start', 'end']);
  return { start: date(v.start), end: date(v.end) };
}
export function decodeFeatureReview(value: unknown, now = Date.now()): FeatureReviewResponse {
  const v = object(value);
  if (v.status === 'unavailable') {
    exact(v, ['status']);
    return { status: 'unavailable' };
  }
  exact(v, ['methodology', 'releaseId', 'current', 'reference', 'status', 'rows']);
  if (v.methodology !== 'feature-review-v1' ||
      (v.status !== 'visible_groups' && v.status !== 'no_visible_groups') ||
      !Array.isArray(v.rows) || v.rows.length > 2000 ||
      (v.status === 'visible_groups') !== (v.rows.length > 0)) throw new Error('invalid report status');
  const current = period(v.current), reference = period(v.reference);
  const a = Date.parse(current.start), b = Date.parse(current.end);
  const c = Date.parse(reference.start), d = Date.parse(reference.end);
  if (!Number.isFinite(now) || b > now || b <= a || d <= c || d > a || b - a !== d - c || b - a > 366 * day) {
    throw new Error('invalid report periods');
  }
  const seen = new Set<string>();
  const rows = v.rows.map((value: unknown): FeatureReviewRow => {
    const row = object(value); exact(row, ['feature', 'role', 'recommendation']);
    const feature = identifier(row.feature), role = identifier(row.role);
    const recommendation = row.recommendation;
    if (recommendation !== 'review_candidate' && recommendation !== 'seasonal_or_recent_change' && recommendation !== 'not_low') {
      throw new Error('invalid recommendation');
    }
    const key = JSON.stringify([feature, role]);
    if (seen.has(key)) throw new Error('duplicate scope');
    seen.add(key);
    return { feature, role, recommendation };
  });
  return { methodology: 'feature-review-v1', releaseId: identifier(v.releaseId), current, reference, status: v.status, rows };
}
export const FEATURE_REVIEW_LABELS: Record<FeatureRecommendation, string> = {
  review_candidate: 'Устойчиво низкое использование — изучить причины',
  seasonal_or_recent_change: 'Недавнее снижение — проверить сезонность и изменения',
  not_low: 'Низкое использование не выявлено',
};
export function featureReviewPeriodLabel(p: Dates): string {
  const last = new Date(Date.parse(p.end) - day).toISOString().slice(0, 10);
  const ru = (s: string) => s.split('-').reverse().join('.');
  return ru(p.start) + ' — ' + ru(last) + ' (UTC)';
}
/** A request result belongs to one generation, account and foreground session. */
export function featureReviewCanApply(input: {
  requestGeneration: number; currentGeneration: number;
  requestToken: string | null; currentToken: string | null;
  foreground: boolean; online: boolean;
}): boolean {
  return input.requestGeneration === input.currentGeneration && !!input.requestToken &&
    input.requestToken === input.currentToken && input.foreground && input.online;
}
