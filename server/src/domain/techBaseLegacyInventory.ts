import { createHash } from 'node:crypto';
import { inspectIntake } from './sharedDtcIntake.ts';

type Obj = Record<string, unknown>;
const object = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const hash = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const escapePointer = (s: string) => s.replace(/~/g,'~0').replace(/\//g,'~1');
const errorText = (e: unknown) => e instanceof Error ? e.message.slice(0,200) : 'Invalid source';
export const candidateDirectory = 'server/data/dtc-candidates/';
export const metadataPaths = new Set([
  candidateDirectory+'sitrak/manifest.json', candidateDirectory+'sitrak/unresolved.json'
]);
export type SourceKind = 'candidate'|'metadata'|'research'|'tabular'|'embedded'|'archive';
export type RowState = 'review_pending'|'duplicate_candidate'|'conflict'|'invalid_package'|'research_pending'|'extraction_pending';
export interface LegacySource { path: string; bytes: Buffer }
export interface LegacyRow {
  path: string; fileSha256: string; pointer: string; occurrenceId: string; recordSha256: string;
  state: RowState; candidateId?: string; canonicalId?: string; identity?: string;
  originalCode?: string; source?: string; locator?: string; extraFields?: string[];
  reason?: string; duplicateOf?: string;
}
export interface LegacyFile {
  path: string; sha256: string; bytes: number; kind: SourceKind;
  state: 'candidate_ready'|'invalid_package'|'research_pending'|'extraction_pending';
  rows: number; reason?: string;
}
const fields = new Set(['protocol','make','ecu','variant','code','description','source','locator','evidence']);
export function sourceKind(path: string): SourceKind | null {
  if (metadataPaths.has(path)) return 'metadata';
  if (path.startsWith(candidateDirectory)) return path.endsWith('.json') ? 'candidate' : 'archive';
  if (/^(server\/data\/|mini-diagnostic\/docs\/|mini-diagnostic\/app\/src\/[^/]+\/assets\/)/.test(path)) {
    if (/\.(tsv|csv)$/i.test(path)) return 'tabular';
    if (/\.json$/i.test(path)) return 'research';
    if (/^(server\/data\/|mini-diagnostic\/app\/src\/[^/]+\/assets\/)/.test(path)) return 'archive';
    if (/(techbase|repair|wiring|source|catalog|diagnostic|reference|research|pinout|fault|dtc)/i.test(path)) return 'archive';
  }
  if (/^mini-diagnostic\/app\/src\/main\/java\/.*\/[^/]*(Reference|Catalog|Dtc|Repair|Wiring|Pinout|Illustration|Knowledge|Fault|Vehicle|Module|Sensor)[^/]*\.kt$/i.test(path)) return 'embedded';
  if (/^server\/src\/domain\/(techbase|miniReferenceSnapshot|sharedDtcCatalog)\.ts$/.test(path)) return 'embedded';
  if (/^docs\/.*(TECHBASE|TRUCK_TECH|DTC)/i.test(path)) return 'archive';
  return null;
}
function rowFor(f: LegacyFile, pointer: string, value: unknown, state: RowState): LegacyRow {
  const recordSha256 = hash(JSON.stringify(value) ?? 'null');
  const r: LegacyRow = {path:f.path,fileSha256:f.sha256,pointer,recordSha256,
    occurrenceId:hash(JSON.stringify([f.path,f.sha256,pointer])),state};
  if (object(value)) {
    if (typeof value.code === 'string') r.originalCode=value.code;
    if (typeof value.source === 'string') r.source=value.source;
    if (typeof value.locator === 'string') r.locator=value.locator;
  }
  return r;
}
function researchOnly(value: Obj): boolean {
  return typeof value.status === 'string' && /research.only|not.importable/i.test(value.status);
}
export function inspectCandidateFile(raw: string) {
  const value: unknown = JSON.parse(raw);
  if (!object(value) || researchOnly(value)) throw Error('Research-only or invalid candidate envelope');
  return inspectIntake(raw);
}
// Only the exact existing intake parser may construct candidate IDs; no format guessing,
// dropping suffixes, source licence inference, or synthetic model associations.
export function auditLegacySources(sources: readonly LegacySource[]) {
  const files: LegacyFile[] = [], rows: LegacyRow[] = [];
  const descriptions = new Map<string, Set<string>>();
  const seenPaths = new Set<string>();
  const first = new Map<string,string>();
  for (const input of [...sources].sort((a,b)=>compare(a.path,b.path))) {
    const kind = sourceKind(input.path);
    if (!kind) continue;
    if (seenPaths.has(input.path)) throw Error('Duplicate source path: '+input.path);
    seenPaths.add(input.path);
    const f: LegacyFile = {path:input.path,sha256:hash(input.bytes),bytes:input.bytes.length,kind,state:'extraction_pending',rows:0};
    files.push(f);
    const add = (r: LegacyRow) => {rows.push(r);f.rows++;};
    if (input.bytes.length>50_000_000) {
      f.reason='Source exceeds bounded parser; extract in separately reviewed chunks';
      continue;
    }
    const raw = input.bytes.toString('utf8');
    if (kind==='candidate') {
      let v: unknown;
      try { v=JSON.parse(raw); } catch {f.state='invalid_package';f.reason='Invalid JSON';continue;}
      let valid = false;
      try {inspectCandidateFile(raw);valid=true;f.state='candidate_ready';}
      catch(e) {f.state='invalid_package';f.reason=errorText(e);}
      if (!object(v)||!Array.isArray(v.records)) continue;
      for (let i=0;i<v.records.length;i++) {
        const original: unknown=v.records[i];
        const r=rowFor(f,'/records/'+i,original,valid?'review_pending':'invalid_package');
        if (object(original)) r.extraFields=Object.keys(original).filter(k=>!fields.has(k)).sort(compare);
        if (!valid) {r.reason=f.reason;add(r);continue;}
        // Preserve the occurrence separately even if normalization produces the same candidate.
        const one=inspectIntake(JSON.stringify({schema:1,origin:v.origin,records:[original]}));
        const [candidateId,normalized]=one.unique[0];
        r.candidateId=candidateId;
        r.identity=JSON.stringify([normalized.protocol,normalized.make,normalized.ecu,normalized.variant,normalized.code]);
        r.canonicalId=JSON.stringify([normalized.protocol,normalized.make,JSON.stringify([normalized.ecu,normalized.variant]),normalized.code]);
        const d=descriptions.get(r.identity)??new Set<string>();
        d.add(hash(normalized.description));descriptions.set(r.identity,d);
        const previous=first.get(candidateId);
        if(previous){r.state='duplicate_candidate';r.duplicateOf=previous;}else first.set(candidateId,r.occurrenceId);
        add(r);
      }
    } else if (kind==='research'||kind==='metadata') {
      f.state='research_pending';
      try {
        const v: unknown=JSON.parse(raw);
        // Heterogeneous files have their original JSON pointers, not guessed DTCs.
        // Each array element is an archival occurrence, even if it is source metadata.
        const walk=(x:unknown,p:string,depth:number):void=>{
          if(depth>32){add(rowFor(f,p,x,'extraction_pending'));return;}
          if(Array.isArray(x)){x.forEach((value,i)=>add(rowFor(f,p+'/'+i,value,'research_pending')));return;}
          if(object(x))for(const k of Object.keys(x).sort(compare))walk(x[k],p+'/'+escapePointer(k),depth+1);
        };
        walk(v,'',0);
        if(!f.rows)add(rowFor(f,'',v,'research_pending'));
      }catch(e){f.state='extraction_pending';f.reason=errorText(e);}
    } else if(kind==='tabular') {
      f.state='research_pending';
      raw.split(/\r?\n/).forEach((line,i)=>{
        if(line.trim())add(rowFor(f,'line:'+String(i+1),line,'research_pending'));
      });
    } else {
      f.reason='File-level inventory only; extract and verify exact entries before mapping';
    }
  }
  const conflicts=[...descriptions].filter(([,d])=>d.size>1).map(([k])=>k).sort(compare);
  const conflictSet=new Set(conflicts);
  for(const r of rows) if(r.identity&&conflictSet.has(r.identity))r.state='conflict';
  const states: Record<string,number>={};
  for(const row of rows)states[row.state]=(states[row.state]??0)+1;
  const summary={schema:1,publication:'none',files:files.length,occurrences:rows.length,
    candidateOccurrences:rows.filter(r=>r.candidateId).length,uniqueCandidates:first.size,
    uniqueIdentities:descriptions.size,conflictingIdentities:conflicts.length,states,
    unresolvedFiles:files.filter(f=>f.state!=='candidate_ready').length};
  const inventorySha256=hash(JSON.stringify({files,rows}));
  return {summary,inventorySha256,files,rows,conflicts};
}

// Existing rejected files remain in the archive by exact Git blob identity,
// not by a broad brand or directory exemption. Any modification must pass intake
// or be relocated to the research archive. Metadata is not a DTC package.
const legacyRejected: Readonly<Record<string,string>> = {
  'hino-a09c-2008-20261207.json':'e8471510c3278a173116c5c85523132216e92c9a',
  'hino-abs-transmission-20261207.json':'5ff9d14b5224d2736a9503f13d37aecd48b7677c',
  'hino-dcu-oem-corrections-20261207.json':'d32137b1cf8225d9c273755c5b80b252f1afb9eb',
  'hino-j08e-denso-gap-20261207.json':'61d8a4492c6f16e7b63ae6b3c096bc711a7df44e',
  'hino-modern-oem-corrections-20261207.json':'fc241ac6d5be04becb7a9fe70bf648d23278a096',
  'hino-n04c-2007-2009-20261207.json':'bd969b09c32d5b29c3388205e7ef7cf0abee745f',
  'hino-n04c-e13c-20261207.json':'2dcb9cb3c664c2e7a59d5a8c9cf92c1301bc7e4d',
  'hino-n04c-e13c-measurements-20261207.json':'844869f6c240bae9afc5b5d610b7cc9f02577c04',
  'hino-oem-monitor-scr-20261207.json':'aee252d9e7fc254ab1cfb38c3861c18d8c248873',
  'hino-tsb-r4-20261207.json':'14e8f920a209fdc56259836193de83d02fce97ab',
  'hino-vcs-hybrid-dcu-20261207.json':'3b5beaf54c4fcdba998ed7b07d338a9cafdc9230'
};
export function candidateAdmission(source:LegacySource): 'candidate'|'legacy_quarantine'|'metadata' {
  if(metadataPaths.has(source.path))return 'metadata';
  if(sourceKind(source.path)!=='candidate')throw Error('Not a candidate JSON package: '+source.path);
  try{inspectCandidateFile(source.bytes.toString('utf8'));return 'candidate';}
  catch(e){
    const relative=source.path.slice(candidateDirectory.length);
    const blob=createHash('sha1').update('blob '+source.bytes.length+'\0').update(source.bytes).digest('hex');
    if(Object.hasOwn(legacyRejected,relative)&&legacyRejected[relative]===blob)return 'legacy_quarantine';
    throw Error(source.path+': '+errorText(e)+'; use research archive for unresolved material');
  }
}
