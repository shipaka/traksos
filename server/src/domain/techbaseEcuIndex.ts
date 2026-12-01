import { createHash } from 'node:crypto';
import { z } from 'zod';
import { TECHBASE_CATALOG } from './techbase.ts';
import { normalizeEcuIdentifier, type EcuIndex } from './techbaseEcuLookup.ts';

const digest = (v:unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const identifier = z.string().max(80).refine(v=>normalizeEcuIdentifier(v)!==null).transform(v=>normalizeEcuIdentifier(v)!);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{
  const d=new Date(v+'T00:00:00Z'); return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;
});
const reference = z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9 ._:/#()-]+$/);
const row = z.object({
  documentId:z.string().min(1).max(100), manufacturer:identifier, partNumber:identifier,
  aliases:z.array(identifier).max(20), revision:identifier,
  sourceLocator:reference, rightsReference:reference, reviewedOn:date
}).strict();
const inputSchema=z.array(row).min(1).max(1000);
export type EcuDraftInput=z.input<typeof inputSchema>;
export type EcuSnapshotRow=z.output<typeof row>&{documentDigest:string};
export type EcuSnapshot={version:1; rows:EcuSnapshotRow[]};
const documentDigest=(id:string)=>{const doc=TECHBASE_CATALOG.find(d=>d.id===id);return doc?digest(doc):null;};

export function buildEcuSnapshot(input:unknown, today:string):EcuSnapshot {
  const values=inputSchema.parse(input);
  const keys=new Set<string>();
  const rows=values.map(value=>{
    const doc=TECHBASE_CATALOG.find(d=>d.id===value.documentId);
    if(!doc||doc.audience!=='master'||doc.kind!=='component'||!doc.componentMake||
        normalizeEcuIdentifier(doc.componentMake)!==value.manufacturer||value.reviewedOn>today)
      throw new RangeError('invalid_catalogue_reference');
    const aliases=[...new Set(value.aliases)].sort();
    if(aliases.includes(value.partNumber)||aliases.length!==value.aliases.length)throw new RangeError('invalid_alias');
    const key=JSON.stringify([value.documentId,value.manufacturer,value.partNumber,value.revision]);
    if(keys.has(key))throw new RangeError('duplicate_reference');
    keys.add(key);
    return {...value,aliases,documentDigest:digest(doc)};
  });
  rows.sort((a,b)=>{const x=JSON.stringify([a.documentId,a.manufacturer,a.partNumber,a.revision]);
    const y=JSON.stringify([b.documentId,b.manufacturer,b.partNumber,b.revision]);return x<y?-1:x>y?1:0;});
  return {version:1,rows};
}
export function snapshotDigest(snapshot:EcuSnapshot):string{return digest(snapshot);}

/** Validate stored canonical representation against the current catalogue.
 * No stale or partially corrupt snapshot is silently served. */
export function readEcuSnapshot(raw:unknown, expectedDigest:string,today:string):EcuSnapshot|null {
  try {
    const envelope=z.object({version:z.literal(1),rows:z.array(row.extend({documentDigest:z.string().regex(/^[a-f0-9]{64}$/)})).min(1).max(1000)}).strict().parse(raw);
    const rebuilt=buildEcuSnapshot(envelope.rows.map(({documentDigest:_digest,...r})=>r),today);
    if(snapshotDigest(rebuilt)!==expectedDigest||snapshotDigest(envelope)!==expectedDigest)return null;
    return rebuilt;
  }catch{return null;}
}
export function projectEcuSnapshot(snapshot:EcuSnapshot):EcuIndex{
  if(snapshot.rows.some(r=>documentDigest(r.documentId)!==r.documentDigest))return {coverage:'unavailable',references:[]};
  return {coverage:'partial',references:snapshot.rows.map(r=>({
    documentId:r.documentId,manufacturer:r.manufacturer,partNumber:r.partNumber,aliases:r.aliases,
    revision:r.revision,reviewedOn:r.reviewedOn,evidenceReference:r.sourceLocator
  }))};
}
