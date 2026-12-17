import type { SyncSummary } from './shopOffline.ts';

type Sync = () => Promise<SyncSummary>;
type Attempt = { ok: true; summary: SyncSummary } | { ok: false };

async function attempt(sync: Sync): Promise<Attempt> {
  try { return { ok: true, summary: await sync() }; }
  catch { return { ok: false }; }
}

function describe(label: string, result: Attempt): string {
  if (!result.ok) return label + ': не удалось завершить обновление';
  const s = result.summary;
  if (s.complete && s.unchanged) return label + ': актуален';
  return label + ': обработано ' + s.added + ', удалено ' + s.removed
    + (s.complete ? '' : ' (не завершено)');
}

/** Separate public indexes have separate durable checkpoints.
 * Never let one failed transfer prevent the other from being attempted.
 * Refresh local reads even after failure: an earlier page may have committed.
 */
export async function syncShopOfflineIndexes(products: Sync, references: Sync): Promise<string> {
  const productResult = await attempt(products);
  const referenceResult = await attempt(references);
  if (productResult.ok && referenceResult.ok &&
      productResult.summary.complete && referenceResult.summary.complete &&
      productResult.summary.unchanged && referenceResult.summary.unchanged) {
    return 'Локальный каталог уже актуален';
  }
  const retry = !productResult.ok || !referenceResult.ok ||
    !productResult.summary.complete || !referenceResult.summary.complete;
  return describe('Товары', productResult) + '; ' +
    describe('Справочные номера', referenceResult) + '.' +
    (retry ? ' Нажмите ещё раз для продолжения.' : '');
}
