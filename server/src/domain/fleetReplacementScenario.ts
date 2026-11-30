import { z } from "zod";

// Amounts are integer RUB kopecks, not floating-point rubles.
const money = z.number().int().min(0).max(1_000_000_000_000);
const range = z.object({ low: money, high: money }).strict()
  .refine(v => v.low <= v.high, "Reversed cost range");
const assumed = range.nullable();
const running = z.object({
  maintenance: assumed,
  operation: assumed,
  downtime: assumed,
  other: assumed,
  residualSale: assumed,
}).strict();
const history = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  through: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  confirmedCost: money,
  coverage: z.enum(["partial", "complete"]),
}).strict().refine(v => validDate(v.from) && validDate(v.through) && v.from <= v.through,
  "Invalid historical dates");
function validDate(value: string): boolean {
  const d = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export const fleetReplacementInput = z.object({
  currency: z.literal("RUB"),
  horizonMonths: z.number().int().min(1).max(120),
  keep: running,
  replace: running.extend({ purchase: assumed, immediateSale: assumed }),
  historical: history.nullable(),
}).strict();

type Range = z.infer<typeof range>;
type Running = z.infer<typeof running>;
type Term = { key: string; value: Range | null; sign: 1 | -1 };
function runningTerms(s: Running): Term[] {
  return [
    { key: "maintenance", value: s.maintenance, sign: 1 },
    { key: "operation", value: s.operation, sign: 1 },
    { key: "downtime", value: s.downtime, sign: 1 },
    { key: "other", value: s.other, sign: 1 },
    { key: "residualSale", value: s.residualSale, sign: -1 },
  ];
}
function cost(terms: Term[]) {
  const missing = terms.filter(t => t.value === null).map(t => t.key);
  if (missing.length) return { netCost: null, missing };
  let low = 0, high = 0;
  for (const t of terms) {
    const v = t.value!;
    low += t.sign === 1 ? v.low : -v.high;
    high += t.sign === 1 ? v.high : -v.low;
  }
  return { netCost: { low, high }, missing };
}

/** Undiscounted prospective scenario, not an appraisal or purchase instruction.
 * Every input range covers the entire common horizon. Historical spending is
 * displayed separately and never added to prospective costs (sunk costs).
 */
export function compareFleetReplacement(raw: unknown) {
  const input = fleetReplacementInput.parse(raw);
  const keep = cost(runningTerms(input.keep));
  const replace = cost([
    ...runningTerms(input.replace),
    { key: "purchase", value: input.replace.purchase, sign: 1 },
    { key: "immediateSale", value: input.replace.immediateSale, sign: -1 },
  ]);
  const delta = keep.netCost && replace.netCost ? {
    low: replace.netCost.low - keep.netCost.high,
    high: replace.netCost.high - keep.netCost.low,
  } : null;
  const comparison = !delta ? "unavailable"
    : delta.high < 0 ? "replacement_range_lower"
    : delta.low > 0 ? "keep_range_lower"
    : delta.low === 0 && delta.high === 0 ? "equal"
    : "ranges_overlap_or_touch";
  return {
    currency: input.currency,
    horizonMonths: input.horizonMonths,
    basis: "undiscounted_prospective_assumptions" as const,
    assumptions: { keep: input.keep, replace: input.replace },
    historical: input.historical,
    keep, replace, replacementMinusKeep: delta, comparison,
  };
}
