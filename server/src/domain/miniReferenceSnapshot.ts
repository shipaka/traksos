import { createHash } from 'node:crypto';
import { TextDecoder } from 'node:util';

// Research-only transport. Never merge with generic DTC records or publish via a public route.
export const MINI_REFERENCE_MAX_BYTES = 32 * 1024 * 1024;
const MAX_ROWS = 100000;
const FORMATS = new Set([
  'spn_fmi','literal','spn_component_only','manufacturer_spn_fmi','manufacturer_display_code',
  'blink','observed_report_mid_code','manufacturer_fc_spn_fmi','extended_dtc_spn_fmi',
  'manufacturer_dtc_spn_fmi','sid_fmi','internal_hex','display_alarm','heater_can_code','heater_lin_code',
  'display_reference','display_reference_partial','display_component_only','display_fault_type_only',
]);
export type MiniReferenceRow = Readonly<{
  family: string; format: string; code: string; description: string; source: string; scope: string;
}>;
export type MiniReferenceSnapshot = Readonly<{
  schema: 1; publication: 'research_only'; rowCount: number; sha256: string;
  rows: readonly MiniReferenceRow[];
}>;
function fail(message: string): never { throw new Error('Mini reference: '+message); }
function objectWithKeys(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('expected object');
  const obj=value as Record<string,unknown>;
  if(Object.keys(obj).length!==keys.length || keys.some(k=>!Object.hasOwn(obj,k))) fail('unexpected fields');
  return obj;
}
function bounded(value: unknown, max: number, label: string, multiline=false): string {
  if(typeof value!=='string' || value.length===0 || value.length>max || !value.trim() ||
    (multiline ? /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/ : /[\u0000-\u001f\u007f-\u009f]/).test(value)) fail('invalid '+label);
  return value;
}
function sourceUrl(value: unknown): string {
  const s=bounded(value,2048,'source');
  let url: URL;
  try { url=new URL(s); } catch { return fail('invalid source URL'); }
  if(url.protocol!=='https:' || !url.hostname || url.username || url.password) fail('source must use HTTPS without credentials');
  return s; // provenance link only; never fetch URLs from a snapshot.
}
function identity(row: Pick<MiniReferenceRow,'family'|'format'|'code'>): string {
  return JSON.stringify([row.family,row.format,row.code]);
}
function compare(a: MiniReferenceRow,b: MiniReferenceRow): number {
  for(const field of ['family','format','code'] as const) {
    if(a[field]<b[field]) return -1;
    if(a[field]>b[field]) return 1;
  }
  return 0;
}
export function parseMiniReferenceSnapshot(raw: Uint8Array, expectedSha256?: string): MiniReferenceSnapshot {
  if(!raw.byteLength || raw.byteLength>MINI_REFERENCE_MAX_BYTES) fail('invalid payload size');
  const sha256=createHash('sha256').update(raw).digest('hex');
  if(expectedSha256!==undefined && (!/^[a-f0-9]{64}$/.test(expectedSha256) || expectedSha256!==sha256)) fail('checksum mismatch');
  const parsed: unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
  const root=objectWithKeys(parsed,['schema','publication','rowCount','rows']);
  if(root.schema!==1 || root.publication!=='research_only') fail('unsupported schema or publication state');
  const input=root.rows;
  if(!Array.isArray(input) || input.length<1 || input.length>MAX_ROWS || root.rowCount!==input.length) fail('row count mismatch');
  const keys=new Set<string>();
  const rows: MiniReferenceRow[]=[];
  for(const item of input) {
    const obj=objectWithKeys(item,['family','format','code','description','source','scope']);
    const family=bounded(obj.family,128,'family');
    if(!/^(vendor|bulletin|trailer|auxiliary):[A-Z0-9_]+$/.test(family)) fail('invalid family');
    const format=bounded(obj.format,64,'format');
    if(!FORMATS.has(format)) fail('unknown format');
    const code=bounded(obj.code,64,'code');
    if(code!==code.trim()) fail('noncanonical code');
    const row=Object.freeze({
      family,format,code,description:bounded(obj.description,8192,'description',true),
      source:sourceUrl(obj.source),scope:bounded(obj.scope,8192,'scope',true),
    });
    const key=identity(row);
    if(keys.has(key)) fail('duplicate key');
    if(rows.length && compare(rows[rows.length-1],row)>=0) fail('unsorted rows');
    keys.add(key); rows.push(row);
  }
  return Object.freeze({schema:1,publication:'research_only',rowCount:rows.length,sha256,rows:Object.freeze(rows)});
}

// Internal staging index only; exact strings preserve leading zeros, manufacturer namespaces and suffixes.
export function createMiniReferenceIndex(snapshot: MiniReferenceSnapshot) {
  const index=new Map(snapshot.rows.map(row=>[identity(row),row]));
  return Object.freeze({
    rowCount: index.size,
    lookup(family:string,format:string,code:string): MiniReferenceRow | undefined {
      return index.get(identity({family,format,code}));
    },
  });
}
