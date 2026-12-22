import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

const BASE = 'https://api.autokontinent.ru/v1/';
const MAX_BODY = 512 * 1024;
const MAX_ROWS = 1000;

export class AutokontinentError extends Error {
  constructor(public readonly code: 'not_configured' | 'authentication' | 'unavailable' | 'bad_response' | 'busy') {
    super(code);
  }
}

export function validAutokontinentArticle(value: string) {
  return /^[\p{L}\p{N}][\p{L}\p{N} ._+/-]{0,99}$/u.test(value);
}

export function validAutokontinentPartId(value: string) {
  return /^[1-9][0-9]{0,17}$/.test(value);
}

function field(value: unknown, limit: number): string | null {
  if (typeof value !== 'string') return null;
  const safe = value.trim();
  return safe && safe.length <= limit && !/[\x00-\x1f\x7f]/.test(safe) ? safe : null;
}

function id(value: unknown): string | null {
  const text = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  return typeof text === 'string' && validAutokontinentPartId(text) ? text : null;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AutokontinentError('bad_response');
  return value as Record<string, unknown>;
}

function purchasePrice(value: unknown): string {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !/^\d{1,9}(?:\.\d{1,2})?$/.test(text)) throw new AutokontinentError('bad_response');
  return text;
}

async function parseResponse(response: Response): Promise<unknown[]> {
  const reader = response.body?.getReader();
  if (!reader) throw new AutokontinentError('bad_response');
  let size = 0;
  let complete = false;
  const chunks: Buffer[] = [];
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) { complete = true; break; }
      size += part.value.byteLength;
      if (size > MAX_BODY) throw new AutokontinentError('bad_response');
      chunks.push(Buffer.from(part.value));
    }
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    if (!Array.isArray(value)) {
      if (value && typeof value === 'object' && [1, '1'].includes((value as Record<string, unknown>).error_code as string | number)) {
        throw new AutokontinentError('authentication');
      }
      throw new AutokontinentError('bad_response');
    }
    if (value.length > MAX_ROWS) throw new AutokontinentError('bad_response');
    return value;
  } finally {
    if (!complete) void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

async function authFromFile(path?: string): Promise<string> {
  if (!path || !isAbsolute(path)) throw new AutokontinentError('not_configured');
  try {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || (stat.mode & 0o077) !== 0 || stat.size > 4096) throw new Error();
      const bytes = Buffer.alloc(4097);
      const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
      if (bytesRead > 4096 || bytesRead !== stat.size) throw new Error();
      const line = /^Authorization: (Basic [A-Za-z0-9+/]+={0,2})\r?\n?$/.exec(bytes.subarray(0, bytesRead).toString('utf8'));
      if (!line) throw new Error();
      return line[1];
    } finally { await file.close(); }
  } catch {
    // Do not leak local paths, upstream error bodies, or request credentials.
    throw new AutokontinentError('not_configured');
  }
}

export const createAutokontinentReader = (authFile?: string, fetcher: typeof fetch = fetch) => {
  let inFlight = 0;

  async function get(method: 'search/part' | 'search/price', parameters: Record<string, string>) {
    if (inFlight >= 3) throw new AutokontinentError('busy');
    inFlight++;
    try {
      const auth = await authFromFile(authFile);
      const url = new URL(method + '.json', BASE);
      url.search = new URLSearchParams(parameters).toString();
      const response = await fetcher(url, {
        method: 'GET', redirect: 'error', signal: AbortSignal.timeout(6000),
        headers: { Authorization: auth, Accept: 'application/json' },
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined);
        throw new AutokontinentError([401, 403].includes(response.status) ? 'authentication' : 'unavailable');
      }
      return await parseResponse(response);
    } catch (error) {
      if (error instanceof AutokontinentError) throw error;
      throw new AutokontinentError(error instanceof SyntaxError ? 'bad_response' : 'unavailable');
    } finally {
      inFlight--;
    }
  }

  return {
    async search(article: string) {
      if (!validAutokontinentArticle(article)) throw new TypeError('invalid_article');
      const rows = await get('search/part', { part_code: article });
      return rows.map(raw => {
        const row = record(raw);
        const partId = id(row.part_id);
        const partCode = field(row.part_code, 100);
        if (!partId || !partCode) throw new AutokontinentError('bad_response');
        return { partId, article: partCode, brand: field(row.brand_name, 120), description: field(row.part_descr, 500) };
      });
    },
    async withCrosses(partId:string){
      if(!validAutokontinentPartId(partId))throw new TypeError('invalid_part_id');
      const rows=await get('search/price',{part_id:partId,show_cross:'true'});
      return rows.flatMap(raw=>{
        const row=record(raw);
        const item=id(row.part_id), article=field(row.part_code,100), brand=field(row.brand_name,120);
        const name=field(row.part_name,300),currency=field(row.currency_name,20);
        if(!item||!article||!validAutokontinentArticle(article)||!brand||!name||!currency||
          !id(row.warehouse_id)||id(row.package)!=='1'||!['RUB','RUR','РУБ','РУБ.','₽'].includes(currency.toUpperCase()))return [];
        if(!/^[1-9]\d{0,8}$/.test(String(row.quantity)))return [];
        let cost:number;
        try{cost=Math.round(Number(purchasePrice(row.price))*100);}catch{return [];}
        if(!cost)return [];
        return [{partId:item,article,brand,name,cost}];
      });
    },
    async offers(partId: string) {
      if (!validAutokontinentPartId(partId)) throw new TypeError('invalid_part_id');
      const rows = await get('search/price', { part_id: partId, show_cross: 'false' });
      return rows.map(raw => {
        const row = record(raw);
        const warehouseId = id(row.warehouse_id);
        if (id(row.part_id) !== partId || !warehouseId) throw new AutokontinentError('bad_response');
        return {
          partId, warehouseId, warehouse: field(row.warehouse_name, 120),
          supplierPrice: purchasePrice(row.price), currency: field(row.currency_name, 20),
          quantity: field(row.quantity, 40),
          packageSize: id(row.package),
          unit: field(row.unit, 30),
          supplierDeliveryAt: field(row.dt_delivery, 50),
        };
      });
    },
  };
};

export type AutokontinentReader = Pick<ReturnType<typeof createAutokontinentReader>,'search'|'offers'>;
