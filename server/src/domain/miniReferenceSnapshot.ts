import { createHash } from 'node:crypto';
import { TextDecoder } from 'node:util';

// Research-only transport. Never merge with generic DTC records or publish via a public route.
export const MINI_REFERENCE_MAX_BYTES = 32 * 1024 * 1024;
// Offline CLI research validation only, not the signed/mobile delivery contract.
export const MINI_RESEARCH_EXPORT_MAX_BYTES = 64 * 1024 * 1024;
const MAX_ROWS = 100000;
const FORMATS = new Set([
  'spn_fmi','literal','spn_component_only','manufacturer_spn_fmi','manufacturer_display_code','manufacturer_display_hex',
  'blink','observed_report_mid_code','observed_autocom_report_code','manufacturer_fc_spn_fmi','extended_dtc_spn_fmi',
  'manufacturer_dtc_spn_fmi','sid_fmi','manufacturer_display_pair','manufacturer_sid_fmi','internal_hex','display_alarm','heater_can_code','heater_lin_code',
  'display_reference','display_reference_partial','display_component_only','display_fault_type_only',
]);
export type MiniRepairMaterial = Readonly<{title:string;url:string}>;
export type MiniRepairReference = Readonly<{
  scope:string;location:string;checks:readonly string[];measurements:readonly string[];
  wiring:string|null;originalPageReviewed:boolean;materials:readonly MiniRepairMaterial[];
}>;
export type MiniReferenceRow = Readonly<{
  family: string; format: string; code: string; description: string; source: string; scope: string;
  repair?: MiniRepairReference | null;
}>;
export type MiniReferenceSnapshot = Readonly<{
  schema: 1 | 2; publication: 'research_only'; rowCount: number; sha256: string;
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
const NO_REPAIR_FORMATS=new Set(['spn_component_only','display_component_only','display_fault_type_only','display_reference_partial','observed_report_mid_code','observed_autocom_report_code']);
function stringList(value:unknown,label:string,min:number,max:number):readonly string[]{
  if(!Array.isArray(value)||value.length<min||value.length>max)fail('invalid '+label+' count');
  return Object.freeze(value.map(v=>bounded(v,4096,label,true)));
}
function parseRepair(value:unknown,family:string,format:string):MiniRepairReference|null{
  if(value===null)return null;
  if(NO_REPAIR_FORMATS.has(format)||family==='bulletin:MAN_FFR_DISPLAY_TYPE')fail('repair on partial reference');
  const obj=objectWithKeys(value,['scope','location','checks','measurements','wiring','originalPageReviewed','materials']);
  if(typeof obj.originalPageReviewed!=='boolean')fail('invalid repair review state');
  if(!Array.isArray(obj.materials)||obj.materials.length>16)fail('invalid material count');
  const urls=new Set<string>();
  const materials=obj.materials.map(value=>{
    const m=objectWithKeys(value,['title','url']);
    const url=sourceUrl(m.url);
    if(urls.has(url))fail('duplicate material URL');
    urls.add(url);
    return Object.freeze({title:bounded(m.title,512,'material title'),url});
  });
  return Object.freeze({
    scope:bounded(obj.scope,8192,'repair scope',true),location:bounded(obj.location,8192,'repair location',true),
    checks:stringList(obj.checks,'repair checks',1,32),measurements:stringList(obj.measurements,'repair measurements',0,32),
    wiring:obj.wiring===null?null:bounded(obj.wiring,8192,'repair wiring',true),
    originalPageReviewed:obj.originalPageReviewed,materials:Object.freeze(materials),
  });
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
  return parseSnapshot(raw, expectedSha256, false);
}
export function parseMiniResearchExport(raw: Uint8Array, expectedSha256?: string): MiniReferenceSnapshot {
  return parseSnapshot(raw, expectedSha256, true);
}
function parseSnapshot(raw: Uint8Array, expectedSha256: string | undefined, offlineResearch: boolean): MiniReferenceSnapshot {
  const maxBytes=offlineResearch ? MINI_RESEARCH_EXPORT_MAX_BYTES : MINI_REFERENCE_MAX_BYTES;
  if(!raw.byteLength || raw.byteLength>maxBytes) fail('invalid payload size');
  const sha256=createHash('sha256').update(raw).digest('hex');
  if(expectedSha256!==undefined && (!/^[a-f0-9]{64}$/.test(expectedSha256) || expectedSha256!==sha256)) fail('checksum mismatch');
  const parsed: unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
  const root=objectWithKeys(parsed,['schema','publication','rowCount','rows']);
  if((root.schema!==1 && root.schema!==2) || root.publication!=='research_only') fail('unsupported schema or publication state');
  const schema=root.schema;
  if(schema===1 && raw.byteLength>MINI_REFERENCE_MAX_BYTES) fail('invalid schema 1 payload size');
  const input=root.rows;
  if(!Array.isArray(input) || input.length<1 || input.length>MAX_ROWS || root.rowCount!==input.length) fail('row count mismatch');
  const keys=new Set<string>();
  const rows: MiniReferenceRow[]=[];
  for(const item of input) {
    const obj=objectWithKeys(item,schema===2?['family','format','code','description','source','scope','repair']:['family','format','code','description','source','scope']);
    const family=bounded(obj.family,128,'family');
    if(!/^(vendor|bulletin|trailer|auxiliary):[A-Z0-9_]+$/.test(family)) fail('invalid family');
    const format=bounded(obj.format,64,'format');
    if(!FORMATS.has(format)) fail('unknown format');
    const code=bounded(obj.code,64,'code');
    if(code!==code.trim()) fail('noncanonical code');
    if(format==='manufacturer_display_hex' && !/^[0-9A-F]{6}$/.test(code)) fail('invalid manufacturer display hex code');
    // New display-pair namespaces are deliberately not generic SPN/FMI or SID/FMI.
    // Accept only the exact bulletin families emitted by the reviewed Mini catalog.
    if(format==='manufacturer_display_pair'){
      const pair=/^SPN (0|[1-9][0-9]{0,5}) FMI (0|[1-9][0-9]?)$/.exec(code);
      if(!['bulletin:FUSO_FE_FG_EEC_C1006210','bulletin:FUSO_FE_FG_DUONIC_C1005630'].includes(family)
        ||!pair||Number(pair[1])>524287||Number(pair[2])>31)fail('invalid manufacturer display pair');
    }
    if(format==='manufacturer_sid_fmi'){
      const pair=/^SID (0|[1-9][0-9]{0,2}) FMI (0|[1-9][0-9]?)$/.exec(code);
      if(family!=='bulletin:DTNA_MERITOR_WABCO_ESC_FL809'||!pair||Number(pair[1])>255||Number(pair[2])>31)
        fail('invalid manufacturer SID/FMI');
    }
    const row=Object.freeze({
      family,format,code,description:bounded(obj.description,8192,'description',true),
      source:sourceUrl(obj.source),scope:bounded(obj.scope,8192,'scope',true),
      ...(schema===2?{repair:parseRepair(obj.repair,family,format)}:{}),
    });
    const key=identity(row);
    if(keys.has(key)) fail('duplicate key');
    if(rows.length && compare(rows[rows.length-1],row)>=0) fail('unsorted rows');
    keys.add(key); rows.push(row);
  }
  return Object.freeze({schema,publication:'research_only',rowCount:rows.length,sha256,rows:Object.freeze(rows)});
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

// Offline research partitioning only. Every chunk is an independently validated
// research_only snapshot with the unchanged row identity, scope and provenance.
export function partitionMiniResearchExport(raw: Uint8Array, expectedSha256?: string, maxBytes=MINI_REFERENCE_MAX_BYTES) {
  if(!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>MINI_REFERENCE_MAX_BYTES) fail('invalid chunk limit');
  const snapshot=parseMiniResearchExport(raw,expectedSha256);
  const chunks: Buffer[]=[];
  const prefix=(count:number)=>JSON.stringify({schema:snapshot.schema,publication:'research_only',rowCount:count}).slice(0,-1)+',"rows":[';
  let rows:string[]=[];
  let rowBytes=0;
  const flush=()=>{
    if(!rows.length)return;
    const bytes=Buffer.from(prefix(rows.length)+rows.join(',')+']}\n','utf8');
    if(bytes.length>maxBytes) fail('chunk exceeds limit');
    parseMiniReferenceSnapshot(bytes);
    chunks.push(bytes);
    rows=[];rowBytes=0;
  };
  for(const row of snapshot.rows){
    const value=JSON.stringify(row);
    const size=Buffer.byteLength(value,'utf8');
    const proposed=()=>Buffer.byteLength(prefix(rows.length+1),'utf8')+rowBytes+size+rows.length+3;
    if(proposed()>maxBytes)flush();
    if(proposed()>maxBytes)fail('row exceeds chunk limit');
    rows.push(value);rowBytes+=size;
  }
  flush();
  return {sourceSha256:snapshot.sha256,rowCount:snapshot.rowCount,chunks};
}
