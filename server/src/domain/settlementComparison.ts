// Read-only comparison for #339. Adapters must first establish the exact
// operation/account/provider identity, signed expected bank movement (including
// separately evidenced fees), finality and statement coverage. No amount-based
// matching, ledger corrections or payment execution happen here.
export interface SettlementRow {
  statementId: string;
  currency: string;
  signedMinor: number;
}
export type SettlementComparison =
  | { status: 'unknown'; reason: 'invalid_input' | 'unknown_outcome' | 'incomplete_statement' | 'invalid_row' | 'conflicting_duplicate' }
  | { status: 'currency_mismatch'; currencies: string[] }
  | { status: 'matched' | 'pending' | 'discrepancy'; expectedMinor: string; observedMinor: string; differenceMinor: string; currency: string; distinctRows: number };

const validCurrency = (value: unknown): value is string => typeof value === 'string' && /^[A-Z]{3}$/.test(value);
const validInstant = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function compareSettlement(input: {
  currency: string;
  expectedSignedMinor: number | null;
  outcomeConfirmed: boolean;
  statementComplete: boolean;
  nowMs: number;
  deadlineMs: number;
  rows: readonly SettlementRow[];
}): SettlementComparison {
  if (!validCurrency(input.currency) || !validInstant(input.nowMs) || !validInstant(input.deadlineMs) ||
      !Array.isArray(input.rows)) return { status: 'unknown', reason: 'invalid_input' };
  const expected = input.expectedSignedMinor;
  if (input.outcomeConfirmed !== true || expected === null) return { status: 'unknown', reason: 'unknown_outcome' };
  if (!Number.isSafeInteger(expected) || expected === 0) return { status: 'unknown', reason: 'invalid_input' };
  if (input.statementComplete !== true) return { status: 'unknown', reason: 'incomplete_statement' };

  const seen = new Map<string, SettlementRow>();
  for (const row of input.rows) {
    if (!row || typeof row.statementId !== 'string' || row.statementId.length === 0 ||
        row.statementId !== row.statementId.trim() || !validCurrency(row.currency) ||
        !Number.isSafeInteger(row.signedMinor) || row.signedMinor === 0)
      return { status: 'unknown', reason: 'invalid_row' };
    const previous = seen.get(row.statementId);
    if (previous && (previous.currency !== row.currency || previous.signedMinor !== row.signedMinor))
      return { status: 'unknown', reason: 'conflicting_duplicate' };
    seen.set(row.statementId, row);
  }
  const wrongCurrencies = [...new Set([...seen.values()].map(row => row.currency).filter(c => c !== input.currency))].sort();
  if (wrongCurrencies.length) return { status: 'currency_mismatch', currencies: wrongCurrencies };

  // BigInt retains exact arithmetic even when multiple safe-sized rows sum
  // above Number.MAX_SAFE_INTEGER. Decimal strings are safe for JSON transport.
  const observed = [...seen.values()].reduce((sum, row) => sum + BigInt(row.signedMinor), 0n);
  const expectedExact = BigInt(expected);
  const difference = observed - expectedExact;
  const direction = expectedExact > 0n ? 1n : -1n;
  const wrongDirection = [...seen.values()].some(row => BigInt(row.signedMinor) * direction < 0n);
  // Distinct opposite-direction movements require their own operation identity.
  // Netting them here could conceal an unrecorded refund or reversal.
  const status = wrongDirection ? 'discrepancy' :
    difference === 0n ? 'matched' :
    observed * direction > expectedExact * direction || input.nowMs >= input.deadlineMs ? 'discrepancy' : 'pending';
  return {
    status, currency: input.currency, expectedMinor: expectedExact.toString(),
    observedMinor: observed.toString(), differenceMinor: difference.toString(), distinctRows: seen.size,
  };
}
