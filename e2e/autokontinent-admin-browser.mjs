import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const { outputFiles } = await build({
  stdin: { contents: `
    import {createRoot} from 'react-dom/client';
    import {AutokontinentAdmin} from './web/src/screens/autokontinentAdmin.tsx';
    import {setToken} from './web/src/api.ts';
    setToken('synthetic-admin');
    window.dropSupplierSession = () => setToken(null);
    createRoot(document.querySelector('main')).render(<AutokontinentAdmin/>);
  `, loader: 'tsx', resolveDir: process.cwd() },
  bundle: true, write: false, jsx: 'automatic', define: { __API_URL__: '""' }, logLevel: 'silent',
});
const css = await readFile(new URL('../web/src/styles.css', import.meta.url));
const server = createServer((req, res) => {
  if (req.url === '/styles.css') { res.writeHead(200, { 'content-type': 'text/css' }); res.end(css); return; }
  if (req.url === '/fixture.js') {
    res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(outputFiles[0].text); return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/styles.css"><main></main><script src="/fixture.js"></script>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  const localChromium = process.env.CHROMIUM_PATH;
  browser = await chromium.launch({ executablePath: localChromium, args: ['--no-sandbox'] });
  const url = 'http://127.0.0.1:' + server.address().port;
  const cards = [
    { partId: '12301', article: 'M7333001', brand: 'Brand A', description: 'Розетка' },
    { partId: '12302', article: 'M7333001', brand: 'Brand B', description: null },
  ];
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const calls = [];
    await page.route('**/api/admin/shop/supplier/autokontinent/**', async route => {
      const request = route.request(), target = new URL(request.url());
      assert.equal(request.method(), 'GET');
      assert.equal(request.headers().authorization, 'Bearer synthetic-admin');
      calls.push(target);
      if (target.pathname.endsWith('/parts')) {
        const article = target.searchParams.get('article');
        if (article === 'OFFLINE') return route.fulfill({ status: 404, json: { error: 'not_found' } });
        return route.fulfill({ json: { candidates: article === 'M7333001' ? cards : [] } });
      }
      const partId = target.pathname.split('/').at(-2);
      if (partId === '12302') return route.fulfill({ json: { partId, offers: [] } });
      return route.fulfill({ json: { partId, offers: [{
        partId, warehouseId: '1', warehouse: 'Тестовый склад', supplierPrice: '123.45',
        currency: 'РУБ', quantity: '>10', packageSize: '1', unit: 'шт', supplierDeliveryAt: null,
      }] } });
    });
    await page.goto(url);
    const input = page.getByLabel('Артикул Автоконтинента');
    await input.fill('M7333001'); await page.getByRole('button', { name: 'Найти карточки' }).click();
    await page.getByRole('button', { name: /Brand A.*Розетка/ }).waitFor();
    assert.equal(calls.length, 1, 'never choose a supplier card automatically');
    await page.getByRole('button', { name: /Brand A.*Розетка/ }).click();
    await page.getByText('Закупочная цена: 123.45 РУБ').waitFor();
    await page.getByText('Остаток: >10 шт').waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.getByRole('button', { name: /Brand B.*Без описания/ }).click();
    await page.getByText('По этой карточке складских предложений нет.').waitFor();
    assert.equal(await page.getByText('Закупочная цена: 123.45 РУБ').count(), 0);
    await input.fill('OFFLINE');
    assert.equal(await page.getByRole('button', { name: /Brand A/ }).count(), 0);
    await page.getByRole('button', { name: 'Найти карточки' }).click();
    await page.getByRole('alert').getByText(/ещё не настроена/).waitFor();
    await input.fill('M7333001'); await page.getByRole('button', { name: 'Найти карточки' }).click();
    await page.getByRole('button', { name: /Brand A/ }).click();
    await page.getByText('Закупочная цена: 123.45 РУБ').waitFor();
    await page.evaluate(() => window.dropSupplierSession());
    await page.getByText('Закупочная цена: 123.45 РУБ').waitFor({ state: 'detached' });
    assert.equal(await input.inputValue(), '');
    assert.equal(await page.getByRole('button', { name: /Brand A/ }).count(), 0);
    await page.close();
    console.log(`OK ${width}px: explicit card, price/availability, empty, not configured and session clear`);
  }
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
