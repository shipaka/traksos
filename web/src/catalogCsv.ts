// Strict, lightweight CSV/TSV parsing for admin-only reference catalog imports.
// Nothing is sent to the server until the administrator verifies the file and
// confirms that they have permission to use the source data.
import {catalogAdmissionReason,catalogAdmissionMessage} from '../../server/src/domain/shopCatalogAdmission.ts';
import {referenceDisplayKey,referenceNumberKey,referenceNumberCollisionMessage} from '../../server/src/domain/shopReferenceIdentity.ts';

export interface CatalogCsvRow {
  brand: string;
  article: string;
  name: string;
  category: string;
  searchTerms?: string;
}

function delimiter(header: string): string {
  const counts: Record<string, number> = { ';': 0, ',': 0, '\t': 0 };
  let quoted = false;
  for (let i = 0; i < header.length; i++) {
    const ch = header[i];
    if (ch === '"') {
      if (quoted && header[i + 1] === '"') i++;
      else quoted = !quoted;
    } else if (!quoted && counts[ch] != null) counts[ch]++;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

function parseRows(text: string, separator: string): {cells:string[];line:number}[] {
  const result: {cells:string[];line:number}[] = [];
  let physicalLine=1, recordLine=1;
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (ch === separator && !quoted) {
      cells.push(cell.trim()); cell = '';
    } else if ((ch === '\n' || ch === '\r') && !quoted) {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      cells.push(cell.trim());
      if (cells.some(Boolean)) result.push({cells,line:recordLine});
      physicalLine++; recordLine=physicalLine;
      cells = []; cell = '';
      if (result.length > 10_001) throw new Error('В файле больше 10 000 строк. Разделите его на несколько файлов.');
    } else {
      cell += ch;
      if(ch==='\r'||(ch==='\n'&&text[i-1]!=='\r'))physicalLine++;
    }
  }
  if (quoted) throw new Error('Некорректные кавычки в CSV: проверьте файл.');
  cells.push(cell.trim());
  if (cells.some(Boolean)) result.push({cells,line:recordLine});
  if (result.length > 10_001)
    throw new Error('В файле больше 10 000 строк. Разделите его на несколько файлов.');
  return result;
}

const aliases: Record<string, string[]> = {
  brand: ['brand', 'manufacturer', 'producer', 'бренд', 'производитель', 'маркадетали'],
  article: ['article', 'sku', 'partnumber', 'partno', 'артикул', 'номерартикула', 'номердетали', 'каталожныйномер'],
  name: ['name', 'title', 'description', 'название', 'наименование', 'деталь', 'названиедетали'],
  category: ['category', 'group', 'категория', 'раздел', 'группа'],
  searchTerms: ['searchterms', 'synonyms', 'aliases', 'синонимы', 'ключевыеслова'],
};
const normalized = (s: string) => s.replace(/^\uFEFF/, '').trim().toLocaleLowerCase('ru-RU').replace(/[\s._-]+/g, '');
const CSV_LIMITS = { brand: 80, article: 100, name: 120, category: 30, searchTerms: 400 } as const;
function validateRecord(row: CatalogCsvRow, line: number): void {
  for(const [field, max] of Object.entries(CSV_LIMITS) as [keyof CatalogCsvRow,number][]) {
    const value=row[field] ?? '';
    if(value.length > max)
      throw new Error(`Строка ${line}: поле «${field}» длиннее ${max} символов. Исправьте файл до загрузки.`);
    if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value))
      throw new Error(`Строка ${line}: запрещённые управляющие символы в поле «${field}».`);
  }
}


export function parseCatalogCsv(text: string, categories: Record<string, string>, sourceLines?:number[]): CatalogCsvRow[] {
  if (text.length > 2_000_000) throw new Error('Файл слишком большой. Максимум 2 МБ текста.');
  const content = text.replace(/^\uFEFF/, '');
  const headerLine = content.split(/\r\n|\r|\n/).find(line=>line.trim())??'';
  const cells = parseRows(content, delimiter(headerLine));
  const headers = (cells.shift()?.cells ?? []).map(normalized);
  const labels:Record<keyof CatalogCsvRow,string>={brand:'бренд',article:'артикул',name:'название',category:'категория',searchTerms:'синонимы'};
  const position = (field: keyof CatalogCsvRow) => {
    const matches=headers.flatMap((header,i)=>aliases[field].includes(header)?[i]:[]);
    if(matches.length>1)throw new Error(`Повторяющаяся колонка «${labels[field]}»: столбцы ${matches.map(i=>i+1).join(', ')}.`);
    return matches[0]??-1;
  };
  const brand = position('brand'), article = position('article'),
    name = position('name'), category = position('category'), searchTerms = position('searchTerms');
  const missing=([['brand',brand],['article',article],['name',name],['category',category]] as const).filter(([,index])=>index<0).map(([field])=>labels[field]);
  if(missing.length)throw new Error('Не найдены обязательные колонки: '+missing.join(', ')+'.');
  if (!cells.length) throw new Error('Файл не содержит деталей.');

  const keys = new Set<string>();
  const normalizedKeys=new Set<string>();
  const result: CatalogCsvRow[] = [];
  const parsedLines:number[]=[];
  for (let i = 0; i < cells.length; i++) {
    const {cells:line,line:sourceLine} = cells[i];
    const rawCategory = (line[category] ?? '').trim();
    const key = Object.keys(categories).find((k) => k === rawCategory ||
      categories[k].toLocaleLowerCase('ru-RU') === rawCategory.toLocaleLowerCase('ru-RU'));
    if (!key) throw new Error(`Строка ${sourceLine}: неизвестная категория «${rawCategory}».`);
    const item = {
      brand: (line[brand] ?? '').trim(), article: (line[article] ?? '').trim(),
      name: (line[name] ?? '').trim(), category: key,
      searchTerms: searchTerms < 0 ? '' : (line[searchTerms] ?? '').trim(),
    };
    if (!item.brand || item.article.length < 2 || item.name.length < 2)
      throw new Error(`Строка ${sourceLine}: укажите бренд, артикул и название.`);
    validateRecord(item, sourceLine);
    const reason=catalogAdmissionReason(item);
    if(reason)throw new Error(`Строка ${sourceLine}: ${catalogAdmissionMessage(reason)}`);
    const brandKey=referenceDisplayKey(item.brand),articleKey=referenceDisplayKey(item.article);
    const identity = JSON.stringify([brandKey,articleKey]);
    if (keys.has(identity)) throw new Error(`Строка ${sourceLine}: артикул повторяется в файле.`);
    const normalized=referenceNumberKey(articleKey);
    if(!normalized)throw new Error(`Строка ${sourceLine}: нужен содержательный номер детали.`);
    const canonical=JSON.stringify([brandKey,normalized]);
    if(normalizedKeys.has(canonical))throw new Error(`Строка ${sourceLine}: ${referenceNumberCollisionMessage}`);
    keys.add(identity);normalizedKeys.add(canonical);
    result.push(item); parsedLines.push(sourceLine);
  }
  if(sourceLines)sourceLines.splice(0,sourceLines.length,...parsedLines);
  return result;
}
