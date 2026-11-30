import { z } from 'zod';
import type { TochkaBuyer, TochkaVat } from './tochkaInvoices.ts';
import { bad } from '../http/router.ts';

const buyerSchema = z.object({
  type: z.enum(['company','ip']),
  taxCode: z.string().regex(/^(?:\d{10}|\d{12})$/),
  secondSideName: z.string().min(2).max(255),
  kpp: z.string().regex(/^\d{9}$/).optional(),
  legalAddress: z.string().max(500).optional(),
  accountId: z.string().max(50).optional(),
  bankName: z.string().max(255).optional(),
  bankCorrAccount: z.string().max(30).optional(),
}).strict().refine(b => b.taxCode.length === (b.type === 'ip' ? 12 : 10));
const vatSchema = z.enum(['without_nds','nds_0','nds_5','nds_7','nds_10','nds_22']);
const schema = z.object({
  version: z.literal(1), buyer: buyerSchema, workVat: vatSchema, serviceVat: vatSchema,
  clientFee: z.number().int().nonnegative().safe(),
}).strict();
export type TochkaBuyerSnapshot = z.infer<typeof schema>;

export function captureTochkaBuyer(buyer: TochkaBuyer, workVat: TochkaVat, serviceVat: TochkaVat,
  clientFee: number): TochkaBuyerSnapshot {
  const result = schema.safeParse({ version: 1, buyer, workVat, serviceVat, clientFee });
  if (!result.success) throw bad('invalid_buyer_snapshot','Проверьте реквизиты и условия счёта');
  return result.data;
}

export function decodeTochkaBuyerSnapshot(raw: unknown): TochkaBuyerSnapshot | null {
  const result = schema.safeParse(raw);
  return result.success ? result.data : null;
}

// Schema projection fixes key order and excludes unknown fields. JSONB object
// key order is not reliable; compare parsed canonical structures instead.
export function sameTochkaBuyerSnapshot(raw: unknown, expected: TochkaBuyerSnapshot): boolean {
  const actual = decodeTochkaBuyerSnapshot(raw);
  return actual !== null && JSON.stringify(actual) === JSON.stringify(expected);
}
