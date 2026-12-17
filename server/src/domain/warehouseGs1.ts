// Deliberately bounded GS1 subset for warehouse intake; not proof of product identity.
export type WarehouseGs1 = { gtin: string; lot: string | null; serial: string | null };
export type WarehouseGs1Result =
  | { ok: true; value: WarehouseGs1; format: 'hri' | 'scanner' }
  | { ok: false; reason: 'format' | 'unsupported_ai' | 'duplicate_ai' | 'invalid_gtin' | 'invalid_value' | 'missing_gtin' };
type Failure = Extract<WarehouseGs1Result, { ok: false }>;
const fail = (reason: Failure['reason']): Failure => ({ ok: false, reason });
const GS = '\x1d';
const allowed = new Set(['01', '10', '21']);

// Keep leading zeroes; never parse product identifiers as numbers.
function validGtin14(value: string) {
  if (value.length !== 14 || /[^0-9]/.test(value) || /^0+$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 13; i++) sum += Number(value[i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - sum % 10) % 10 === Number(value[13]);
}

/**
 * Accept only explicit (01)...(10)...(21)... text or scanner text with
 * AIM prefix ]C1 (GS1-128) / ]d2 (GS1 DataMatrix) and ASCII GS between
 * variable-length fields. No inference of missing separators. This MVP
 * intentionally accepts a conservative ASCII subset of lot/serial characters;
 * other valid GS1 elements require operator review, never silent truncation.
 */
export function parseWarehouseGs1(input: unknown): WarehouseGs1Result {
  if (typeof input !== 'string' || !input.length || input.length > 128) return fail('format');
  const hri = input.startsWith('(');
  if (!hri && !input.startsWith(']C1') && !input.startsWith(']d2')) return fail('format');
  let rest = hri ? input : input.slice(3);
  if (!rest) return fail('format');
  const values = new Map<string, string>();
  while (rest.length) {
    const header = hri ? /^\((\d{2,4})\)/.exec(rest) : /^(\d{2})/.exec(rest);
    if (!header) return fail('format');
    const ai = header[1];
    if (!allowed.has(ai)) return fail('unsupported_ai');
    if (values.has(ai)) return fail('duplicate_ai');
    rest = rest.slice(header[0].length);
    let value: string;
    if (hri) {
      const end = rest.indexOf('(');
      value = end < 0 ? rest : rest.slice(0, end);
      rest = end < 0 ? '' : rest.slice(end);
    } else if (ai === '01') {
      value = rest.slice(0, 14);
      rest = rest.slice(14);
    } else {
      const end = rest.indexOf(GS);
      value = end < 0 ? rest : rest.slice(0, end);
      rest = end < 0 ? '' : rest.slice(end + 1);
      if (end >= 0 && !rest) return fail('format');
    }
    if (ai === '01') {
      if (!validGtin14(value)) return fail('invalid_gtin');
    } else if (value.length < 1 || value.length > 20 || /[^A-Za-z0-9._/\-]/.test(value)) {
      return fail('invalid_value');
    }
    values.set(ai, value);
  }
  const gtin = values.get('01');
  if (!gtin) return fail('missing_gtin');
  return { ok: true, format: hri ? 'hri' : 'scanner',
    value: { gtin, lot: values.get('10') ?? null, serial: values.get('21') ?? null } };
}
