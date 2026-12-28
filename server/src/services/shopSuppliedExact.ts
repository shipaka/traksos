import { readFileSync } from 'node:fs';
import { z } from 'zod';
import {
  catalogAdmissionReason, catalogArticleContainsVin, referenceNumberKey,
} from '../domain/shopSearchTerms.ts';

const sources = {
  luzar: {
    brand: 'LUZAR', pages: 52, categories: ['cooling', 'climate', 'engine'],
    sha: '769ac4ffc68a156baeba2ccec384ccbc1a10a7c30a040262536567f2bff90a47',
  },
  sinotruk: {
    brand: 'Sinotruk', pages: 48, categories: ['cabin', 'filtration'],
    sha: '0f4a438eca329e3a4edf997b1ef291f8a53fde8e466d94fb6a2d801999860671',
  },
  tangde: {
    brand: 'TangDe', pages: 85, categories: ['light'],
    sha: '5c1bae70ebf286944bd25b0733a4df417a155dd6fdfa88ce280d4ea8084457f1',
  },
  krauf: {
    brand: 'KRAUF', pages: 249, categories: ['fuel'],
    sha: '6e530495d5dec7858fca98381f0c2ed263b074305389daf754fb353fa57fd4f4',
  },
};
const brands = new Set(Object.values(sources).map(source => source.brand.toUpperCase()));

const printedTangDe = /^TD04-63-1[0-9]{2}[AB]{2}-[0-9]{6}$/;
const articleInput = /^[A-Za-z0-9][A-Za-z0-9АаСс ._+/-]{1,39}$/;
const evidenceSchema = z.object({
  url: z.string().url().max(512),
  locator: z.string().min(1).max(200),
  fact: z.string().min(1).max(300),
}).strict();
const entrySchema = z.object({
  brand: z.string().min(1).max(80),
  article: z.string().regex(articleInput),
  name: z.string().min(2).max(250).refine(name => !/[\p{Cc}\p{Cf}]/u.test(name)),
  category: z.string().min(1).max(24),
  productId: z.string().regex(/^part_[0-9a-f]{20}$/),
  sourceId: z.enum(['luzar', 'sinotruk', 'tangde', 'krauf']),
  sourceSha256: z.string(),
  sourcePages: z.array(z.number().int().positive()).min(1).max(12),
  sourceRowIds: z.array(z.string()).min(1).max(12),
  aliases: z.array(z.string().regex(articleInput)).min(1).max(3).optional(),
  externalEvidence: z.array(evidenceSchema).min(1).max(4).optional(),
}).strict();
const snapshotSchema = z.object({
  version: z.literal(1),
  batch: z.literal('supplied-20261226'),
  scope: z.literal('commercial-exact-reference-only'),
  entries: z.array(entrySchema).min(1).max(64),
}).strict();

export type SuppliedCatalogReference = Pick<z.infer<typeof entrySchema>, 'brand' | 'article' | 'name' | 'category'>;
type ExactMatch = {
  reference: SuppliedCatalogReference;
  numberKeys: readonly string[];
};

function exactKey(article: string) {
  if (!articleInput.test(article)) return null;
  if (!catalogArticleContainsVin(article)) return 'number:' + referenceNumberKey(article);
  // Keep the PDF's exact separators on this small, explicitly indexed family.
  // The compact value can be entered as a VIN and must never be a lookup key.
  const printed = article.toUpperCase();
  return printedTangDe.test(printed) ? 'printed:' + printed : null;
}

function readSnapshot() {
  const snapshot = snapshotSchema.parse(JSON.parse(readFileSync(
    new URL('../shop-data/supplied-exact-references.json', import.meta.url), 'utf8',
  )));
  const matches = new Map<string, ExactMatch>();
  const productIds = new Set<string>();
  for (const entry of snapshot.entries) {
    const { brand, article, name, category, productId, sourceId, sourceSha256, sourcePages, sourceRowIds } = entry;
    const source = sources[sourceId];
    if (brand !== source.brand || !source.categories.includes(category) || sourceSha256 !== source.sha ||
        sourcePages.some(page => page > source.pages) || productIds.has(productId) ||
        sourceRowIds.some(id => {
          const locator = /^(luzar|sinotruk|tangde|krauf):([0-9]{3}):[0-9]{6}$/.exec(id);
          return locator?.[1] !== sourceId || !sourcePages.includes(Number(locator[2]));
        }) || entry.externalEvidence?.some(({ url }) => {
          const sourceUrl = new URL(url);
          return sourceUrl.protocol !== 'https:' || !!sourceUrl.username || !!sourceUrl.password || !!sourceUrl.port ||
            !['luzar.ru', 'www.media.stellantis.com'].includes(sourceUrl.hostname);
        })) {
      throw new Error('Invalid supplied catalogue reference provenance');
    }
    productIds.add(productId);
    // Validate public text as usual, including every ordinary article. The
    // only VIN-shaped exception uses the original TangDe PDF pattern AND the
    // immutable snapshot. It never enters review, archive, or supplier data.
    if (sourceId === 'tangde' && (!printedTangDe.test(article) || !catalogArticleContainsVin(article)) ||
        entry.aliases && sourceId !== 'luzar' ||
        catalogAdmissionReason({ brand, article: sourceId === 'tangde' ? '' : article, name })) {
      throw new Error('Invalid supplied catalogue reference');
    }
    const spellings = [article, ...(entry.aliases ?? [])];
    const match = {
      reference: { brand, article, name, category },
      numberKeys: [...new Set(spellings.map(referenceNumberKey))],
    };
    for (const spelling of spellings) {
      const key = exactKey(spelling);
      if (!key || matches.has(key) || sourceId !== 'tangde' && catalogArticleContainsVin(spelling)) {
        throw new Error('Invalid or ambiguous supplied catalogue reference');
      }
      matches.set(key, match);
    }
  }
  return matches;
}

let matches: ReturnType<typeof readSnapshot> | undefined;

export function findSuppliedExactReference(query: string): ExactMatch | null {
  if (query.length > 100 || /[\p{Cc}\p{Cf}]/u.test(query)) return null;
  const text = query.trim();
  const prefix = /^([A-Za-z]+) +(.+)$/.exec(text);
  const qualified = prefix && brands.has(prefix[1]!.toUpperCase()) ? prefix : null;
  const key = exactKey(qualified?.[2] ?? text);
  if (!key) return null;
  matches ??= readSnapshot();
  const match = matches.get(key);
  if (!match || qualified && qualified[1]!.toUpperCase() !== match.reference.brand.toUpperCase()) return null;
  return match;
}
