import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findSuppliedExactReference, type SuppliedCatalogReference } from '../src/services/shopSuppliedExact.ts';

const { entries } = JSON.parse(readFileSync(
  new URL('../src/shop-data/supplied-exact-references.json', import.meta.url), 'utf8',
)) as { entries: (SuppliedCatalogReference & {
  aliases?: string[]; externalEvidence?: unknown[]; sourcePages: number[]; sourceRowIds: string[];
})[] };

const climate = 'LFh 08B4';
const compound = 'WG9725191102+WG9725191103';
const tangDe = 'TD04-63-111AA-126535';

test('the 43 supplied exact catalogue rows resolve to their original display and minimal contract', () => {
  const counts = new Map<string, number>();
  const sourceAliases: [string, string][] = [];
  for (const { brand, article, name, category, aliases } of entries) {
    counts.set(brand, (counts.get(brand) ?? 0) + 1);
    const expected = { brand, article, name, category };
    for (const query of [article, `  ${article.toLowerCase()}  `, `${brand.toLowerCase()}  ${article}`]) {
      assert.deepEqual(findSuppliedExactReference(query)?.reference, expected, query);
    }
    for (const alias of aliases ?? []) {
      assert.deepEqual(findSuppliedExactReference(alias)?.reference, expected, alias);
      sourceAliases.push([article, alias]);
    }
    if (brand === 'TangDe') {
      assert.equal(findSuppliedExactReference(article.replaceAll('-', '')), null, article);
    }
  }
  assert.deepEqual(Object.fromEntries(counts), { LUZAR: 25, Sinotruk: 4, TangDe: 13, KRAUF: 1 });
  assert.deepEqual(sourceAliases, [
    ['LRс 12K1', 'LRc 12K1'],
    ['LRс 12Y8', 'LRc 12Y8'],
    ['LRIC 12А5', 'LRIC 12A5'],
  ]);
  assert.equal(findSuppliedExactReference('  lfH._/08b4')?.reference.article, climate);
  assert.equal(findSuppliedExactReference('BKQF34A')?.reference.article, 'BKQF34-A');
  assert.equal(findSuppliedExactReference('WG9725191102 + WG9725191103')?.reference.article, compound);
});

test('the five reviewed entries only expose their verified supplier SKU, with evidence kept server-side', () => {
  const reviewed = entries.filter(entry => entry.externalEvidence);
  assert.deepEqual(reviewed.map(entry => [entry.article, entry.category]), [
    ['LWP 0653', 'cooling'], ['LB 03063', 'engine'], ['LB 03064', 'engine'], ['LRc 1631', 'cooling'], ['KR0008P', 'fuel'],
  ]);
  assert.deepEqual(reviewed[0].sourcePages, [8, 31]);
  assert.deepEqual(reviewed[0].sourceRowIds, ['luzar:031:010049']);
  assert.deepEqual(reviewed[4].sourcePages, [2, 147]);
  for (const article of ['LWP 0346', '415 403 112 0', '415 403 122 0', '245-1307010-А1-01М',
    '245-1307010-А1-05М', '6PK1275', '51867711', '90412220']) {
    assert.equal(findSuppliedExactReference(article), null, article);
  }
});

test('the supplied matcher requires the full printed article or a verified spelling', () => {
  for (const query of [
    'TD0463111AA126535', 'TangDe TD0463111AA126535', 'TD04 63 111AA 126535', 'TD04–63–111AA–126535',
    'TD04-63-111AA-12653', 'TD04-63-111AA-126536', 'TD04-63-111AA--126535', 'TD04-63-111-A-A-126535',
    'VIN: TD04-63-111AA-126535', 'XW8ZZZ61ZJG012345', 'VIN: XW8 ZZZ61ZJG012345',
    'WG9725191102', 'WG9725191103', 'WG9725191102WG9725191103', 'WG9725191103+WG9725191102',
    'WG9725191102/WG9725191103', 'WG9725191102＋WG9725191103',
    'LFh 08B', 'LFh 08B40', 'Купить LFh 08B4', 'LFh 08B4 фильтр', 'SKU-LFh 08B4', '97212-4B100',
    'LFh 08В4', 'LRс 10CC', 'Sinotruk LFh 08B4', 'LUZAR TD04-63-111AA-126535',
    'LFh\n08B4', 'LFh\u200b08B4', 'LFh 08B4\n', 'LFh 08B4%00',
  ]) {
    assert.equal(findSuppliedExactReference(query), null, JSON.stringify(query));
  }
});

test('ordinary shop search keeps filtered local results and pages the supplied reference without supplier lookup',
  { timeout: 60000 }, async () => {
    const { setup, ok } = await import('./helpers.ts');
    const { ShopService } = await import('../src/services/shop.ts');
    const t = await setup();
    try {
      const admin = await t.login('+79990000001');
      const buyer = await t.login('+79997111124', 'client');
      const lookupInputs: string[][] = [];
      const service = new ShopService(t.db, null as any, t.app.settings, async seeds => {
        lookupInputs.push(seeds.map(seed => seed.article));
        return { quotes: [], failed: false };
      });
      const path = (q: string, extra = '') => '/api/shop/search?q=' + encodeURIComponent(q) + extra;
      const httpSearch = async (q: string, extra = '') => ok(await t.api('GET', path(q, extra), undefined, buyer.token));
      const settings = async (enabled: boolean) => ok(await t.api('PUT', '/api/admin/settings/shop', { enabled }, admin.token));
      const product = async (body: { name: string; brand: string | null; article: string | null; category: string; stock: number; price?: number }) =>
        ok(await t.api('POST', '/api/admin/shop/products', { price: 100000, ...body, active: true }, admin.token));
      const expected = findSuppliedExactReference(climate)?.reference;
      assert.ok(expected);

      await settings(false);
      assert.equal((await t.api('GET', path(tangDe))).status, 401);
      const closed = await httpSearch(tangDe);
      assert.equal(closed.total, 0);
      assert.equal(closed.catalogReferences, undefined);
      assert.equal((await service.search(tangDe)).total, 0);
      assert.equal(lookupInputs.length, 0);

      await settings(true);
      for (const query of [tangDe, climate, `Sinotruk ${compound}`]) {
        const found = await httpSearch(query, '&category=all&includeKits=1');
        assert.deepEqual(found.catalogReferences, [findSuppliedExactReference(query)?.reference]);
        assert.equal(found.catalogReferenceVersion, 1);
        assert.equal(found.total, 1);
        assert.deepEqual(found.items, []);
        assert.equal(found.quotes, undefined);
        assert.equal(found.offersEnabled, false);
      }
      assert.equal((await httpSearch('TD0463111AA126535')).catalogReferences, undefined);
      assert.equal((await httpSearch('LUZAR ' + tangDe)).catalogReferences, undefined);

      const outOfStock = await product({
        name: 'Позиция без остатка', brand: 'LUZAR', article: climate, category: 'climate', stock: 0,
      });
      await product({
        name: 'Локальная позиция без цены', brand: 'LUZAR', article: climate, category: 'climate', stock: 5, price: 0,
      });
      const unavailable = await service.search(climate, 'climate');
      assert.deepEqual(unavailable.items, []);
      assert.deepEqual(unavailable.catalogReferences, [expected]);
      assert.equal(unavailable.total, 1);
      assert.equal(lookupInputs.length, 0);

      const other = await product({
        name: 'Локальная деталь другого производителя', brand: 'Fixture', article: 'LFh 08B4', category: 'climate', stock: 3,
      });
      const page0 = await service.search(climate, 'climate', 0, 1);
      assert.deepEqual(page0.items.map(p => p.id), [other.id]);
      assert.equal(page0.catalogReferenceVersion, 1);
      assert.deepEqual(page0.catalogReferences, []);
      assert.equal(page0.total, 2);
      const page1 = await service.search(climate, 'climate', 1, 1);
      assert.deepEqual(page1.items, []);
      assert.deepEqual(page1.catalogReferences, [expected]);
      assert.equal(page1.total, 2);
      assert.equal(page1.page, 1);
      assert.equal(page1.limit, 1);
      assert.equal(page1.offersEnabled, false);
      assert.deepEqual((await service.search(climate, 'climate', 2, 1)).catalogReferences, []);

      const exact = await product({
        name: 'Складская деталь', brand: 'luzar', article: 'LFh-08B4', category: 'climate', stock: 2,
      });
      const wrongCategory = await product({
        name: 'Позиция в другом узле', brand: 'LUZAR', article: climate, category: 'cabin', stock: 4,
      });
      for (const index of [0, 1, 2]) {
        const page = await service.search(climate, 'climate', index, 1);
        assert.deepEqual(page.catalogReferences, [], `dedup on page ${index}`);
        assert.equal(page.total, 2);
      }
      const qualified = await service.search('LUZAR LFH08B4', 'climate');
      assert.deepEqual(qualified.items.map(p => p.id), [exact.id]);
      assert.deepEqual(qualified.catalogReferences, []);
      assert.equal(qualified.total, 1);
      const cyrillic = await product({
        name: 'Складской радиатор', brand: 'LUZAR', article: 'LRс 12K1', category: 'cooling', stock: 2,
      });
      const alias = await service.search('LRc12K1', 'cooling');
      assert.deepEqual(alias.items.map(p => p.id), [cyrillic.id]);
      assert.deepEqual(alias.catalogReferences, []);
      assert.equal(alias.total, 1);
      const wrongSection = await service.search(climate, 'cabin');
      assert.deepEqual(wrongSection.catalogReferences, []);
      assert.deepEqual(wrongSection.items.map(p => p.id), [wrongCategory.id]);
      assert.equal(wrongSection.total, 1);
      const inStock = await service.search(climate, 'climate', 0, 24, {}, true);
      assert.deepEqual(new Set(inStock.items.map(p => p.id)), new Set([exact.id, other.id]));
      assert.deepEqual(inStock.catalogReferences, []);
      assert.equal(inStock.inStockOnly, true);

      const technicalPath = '/api/admin/shop/products/' + exact.id + '/technical-specs';
      // Setting the SKU identity creates an empty technical-specs revision.
      const initialTechnical = ok(await t.api('GET', technicalPath, undefined, admin.token)).item;
      assert.ok(initialTechnical?.revision);
      assert.equal(initialTechnical.attributes, null);
      ok(await t.api('PUT', technicalPath, {
        expectedRevision: initialTechnical.revision, attributes: { voltages: [24] }, sourceNote: 'Учебный источник',
      }, admin.token));
      const filtered = await service.search(climate, 'climate', 0, 24, { voltage: 24 });
      assert.deepEqual(filtered.items.map(p => p.id), [exact.id]);
      assert.deepEqual(filtered.catalogReferences, []);
      assert.equal(filtered.technicalFilterVersion, 1);

      const vehicle = ok(await t.api('POST', '/api/vehicles', { brand: 'КамАЗ', model: '54901', year: 2022 }, buyer.token));
      const target = { kind: 'vehicle' as const, id: vehicle.id };
      const review = { target, productIds: [exact.id, outOfStock.id], original: true, evidence: 'Учебный каталог' };
      const reviewPath = '/api/admin/shop/fitments';
      const preview = ok(await t.api('POST', reviewPath, { ...review, action: 'preview' }, admin.token));
      ok(await t.api('POST', reviewPath, { ...review, action: 'confirm', revision: preview.revision }, admin.token));
      const scoped = await service.search(climate, 'climate', 0, 24, {}, false, false, target);
      assert.equal(scoped.fitmentVersion, 1);
      assert.deepEqual(scoped.items.map(p => [p.id, p.fitConfirmed, 'oeKind' in p && p.oeKind]), [[exact.id, true, 'original']]);
      assert.equal(scoped.total, 1);
      assert.deepEqual(scoped.catalogReferences, []);
      assert.equal(scoped.offersEnabled, false);
      assert.deepEqual((await httpSearch(climate, '&vehicleId=' + vehicle.id)).catalogReferences, []);

      await product({name:'LFh 08B4 расходник',brand:null,article:null,category:'climate',stock:3});
      const ranked = await service.search(climate, 'climate', 0, 1);
      assert.deepEqual(ranked.items.map(p => p.id), [exact.id], 'a nullable text hit cannot precede the exact local SKU');

      assert.equal(lookupInputs.length, 0);
      const ordinary = await service.search('0068852', 'all');
      assert.equal(ordinary.archiveMode, true);
      assert.ok(lookupInputs.flat().includes('0068852'));
      assert.equal(ordinary.catalogReferences, undefined);
    } finally {
      await t.close();
    }
  });
