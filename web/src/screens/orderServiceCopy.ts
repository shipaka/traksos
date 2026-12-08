import { RESULTS } from '../dict.ts';

// These are presentation labels for the existing server result codes, not new
// statuses, billing rules or eligibility rules.
const TOW_RESULTS: Record<string, string> = {
  solved: 'Машина доставлена',
  cause_found: 'Эвакуация не завершена — причина известна',
  not_found: 'Эвакуация не завершена — причина не установлена',
};

export function orderResultOptions(service: string): Record<string, string> {
  return service === 'tow' ? TOW_RESULTS : RESULTS;
}

export function orderResultLabel(service: string, result: string): string {
  return orderResultOptions(service)[result] ?? RESULTS[result] ?? result;
}
