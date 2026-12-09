import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCatalogCsv} from '../../web/src/catalogCsv.ts';
const categories={brakes:'Тормоза'};
test('CSV source positions count empty rows and multiline quoted records without altering DTO',()=>{
  const lines:number[]=[];
  const rows=parseCatalogCsv('бренд;артикул;название;категория;синонимы\r\n\r\nA;01;"Колодка\r\nпередняя";brakes;тест\r\nB;02;Диск;brakes;',categories,lines);
  assert.deepEqual(lines,[3,5]);
  assert.equal(rows[0]?.article,'01');
  assert.equal(rows[0]?.searchTerms,'тест');
  assert.deepEqual(Object.keys(rows[0]!).sort(),['article','brand','category','name','searchTerms']);
  assert.throws(()=>parseCatalogCsv('бренд;артикул;название;категория\n\nA;01;Колодка;bad',categories),/Строка 3:/);
  assert.throws(()=>parseCatalogCsv('бренд;артикул;название;категория\nA;01;"Колодка\nпередняя";brakes\nB;02;Диск;bad',categories),/Строка 4:/);
});
test('CSV missing column error names only the absent header',()=>{
  assert.throws(()=>parseCatalogCsv('бренд;название;категория\nA;Диск;brakes',categories),e=>e instanceof Error&&e.message==='Не найдены обязательные колонки: артикул.');
});
test('CSV rejects competing aliases for a column instead of silently choosing first',()=>{
  assert.throws(()=>parseCatalogCsv('бренд;артикул;sku;название;категория\nA;01;02;Диск;brakes',categories),/Повторяющаяся колонка «артикул»: столбцы 2, 3/);
});
