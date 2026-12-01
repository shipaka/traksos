export interface DtcSearchScope {
  audience:'driver'|'master';
  code?:string;
  vehicle?:{kind:DtcApplicability['vehicle_kind'];make:string;model:string};
}
import { createHash } from 'node:crypto';
import type { Queryable } from '../db/index.ts';
import { techBaseAudience } from './techbase.ts';

export interface DtcKey { protocol: string; make: string; ecu: string; code: string }
export interface DtcApplicability {
  id: string; vehicle_kind: 'truck' | 'trailer' | 'component';
  vehicle_make: string; vehicle_model: string; generation: string;
  year_from: number | null; year_to: number | null;
  component_variant: string; system_name: string; evidence_url: string;
}
export interface DtcContent extends DtcKey {
  title_en: string; title_ru: string | null;
  detail_en: string | null; detail_ru: string | null;
  source_url: string; source_license: string; review_state: string;
  applicability: DtcApplicability[];
}
interface Approval { content_sha256: string; audience: 'driver' | 'master'; permission_basis: string }
type JoinedRow = Omit<DtcContent, 'applicability'> & Approval & {
  applicability_id: string | null; vehicle_kind: DtcApplicability['vehicle_kind'] | null;
  vehicle_make: string | null; vehicle_model: string | null; generation: string | null;
  year_from: number | null; year_to: number | null; component_variant: string | null;
  system_name: string | null; evidence_url: string | null;
};
export function dtcIdentity(d: DtcKey): string {
  return JSON.stringify([d.protocol, d.make, d.ecu, d.code]);
}
const hash = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
// Explicit field order: input object insertion order and query row order do not affect revision.
export function canonicalDtc(d: DtcContent): DtcContent {
  return {
    protocol:d.protocol, make:d.make, ecu:d.ecu, code:d.code,
    title_en:d.title_en, title_ru:d.title_ru, detail_en:d.detail_en, detail_ru:d.detail_ru,
    source_url:d.source_url, source_license:d.source_license, review_state:d.review_state,
    applicability: d.applicability.map(a => ({
      id:a.id, vehicle_kind:a.vehicle_kind, vehicle_make:a.vehicle_make,
      vehicle_model:a.vehicle_model, generation:a.generation, year_from:a.year_from,
      year_to:a.year_to, component_variant:a.component_variant,
      system_name:a.system_name, evidence_url:a.evidence_url,
    })).sort((a,b) => compare(a.id,b.id)),
  };
}
export function dtcRevision(d: DtcContent): string { return hash(JSON.stringify(canonicalDtc(d))); }
export function publishedDtc(d: DtcContent, p: Approval, roles: string[]) {
  if (d.review_state !== 'approved' || !d.source_url.trim() || !d.source_license.trim()
      || !p.permission_basis.trim() || p.content_sha256 !== dtcRevision(d)
      || !techBaseAudience(roles).includes(p.audience)) return null;
  return { id: dtcIdentity(d), revision: dtcRevision(d), audience:p.audience, ...canonicalDtc(d) };
}
export type PublishedDtc = NonNullable<ReturnType<typeof publishedDtc>>;
export interface VehicleFilter {
  kind: DtcApplicability['vehicle_kind']; make: string; model: string;
  generation?: string; year?: number; variant?: string; system?: string;
}
// Unknown evidence is not treated as an exact vehicle match. Generic codes remain
// available through code search, not through an invented model association.
export function matchesVehicle(a: DtcApplicability, v: VehicleFilter): boolean {
  const eq = (x:string,y:string) => x.toLowerCase() === y.toLowerCase();
  if (!v.make || !v.model || !a.vehicle_make || !a.vehicle_model || !a.evidence_url.trim()) return false;
  if (a.vehicle_kind !== v.kind || !eq(a.vehicle_make,v.make) || !eq(a.vehicle_model,v.model)) return false;
  if (a.generation && (!v.generation || !eq(a.generation,v.generation))) return false;
  if (a.component_variant && (!v.variant || !eq(a.component_variant,v.variant))) return false;
  if (v.year !== undefined && (!Number.isInteger(v.year) || a.year_from === null || a.year_to === null || v.year < a.year_from || v.year > a.year_to)) return false;
  if (v.year === undefined && (a.year_from !== null || a.year_to !== null)) return false;
  return !v.system || eq(a.system_name,v.system);
}
export function vehicleDtc(records: PublishedDtc[], v: VehicleFilter) {
  return records.filter(d => d.applicability.some(a => matchesVehicle(a,v)));
}
export async function readPublishedDtc(db: Queryable, roles: string[], scope?: DtcSearchScope): Promise<PublishedDtc[]> {
  if (techBaseAudience(roles).length === 0) return [];
  const params: unknown[]=[];
  const filters:string[]=[];
  if(scope){
    if(!techBaseAudience(roles).includes(scope.audience))return [];
    params.push(scope.audience);filters.push('p.audience= publication, description and applicability are from one DB snapshot.
  const rows = await db.query<JoinedRow>(`
    select d.protocol,d.make,d.ecu,d.code,d.title_en,d.title_ru,d.detail_en,d.detail_ru,
      d.source_url,d.source_license,d.review_state,p.content_sha256,p.audience,p.permission_basis,
      a.id as applicability_id,a.vehicle_kind,a.vehicle_make,a.vehicle_model,a.generation,
      a.year_from,a.year_to,a.component_variant,a.system_name,a.evidence_url
    from diagnostic_codes d
    join diagnostic_code_publication p on p.protocol=d.protocol and p.make=d.make and p.ecu=d.ecu and p.code=d.code
    left join diagnostic_code_applicability a on a.protocol=d.protocol and a.make=d.make and a.ecu=d.ecu and a.code=d.code
    where d.review_state='approved' ${filters.length?'and '+filters.join(' and '):''}
  `,params);
  const grouped = new Map<string,{ content:DtcContent; approval:Approval }>();
  for (const r of rows) {
    const id = dtcIdentity(r);
    let g = grouped.get(id);
    if (!g) {
      g = { content:canonicalDtc({...r,applicability:[]}), approval:r };
      grouped.set(id,g);
    }
    if (r.applicability_id !== null) {
      g.content.applicability.push({
        id:r.applicability_id, vehicle_kind:r.vehicle_kind!, vehicle_make:r.vehicle_make!,
        vehicle_model:r.vehicle_model!, generation:r.generation!, year_from:r.year_from,
        year_to:r.year_to, component_variant:r.component_variant!, system_name:r.system_name!,
        evidence_url:r.evidence_url!,
      });
    }
  }
  const records: PublishedDtc[] = [];
  for (const g of grouped.values()) {
    const d = publishedDtc(g.content,g.approval,roles);
    if (d) records.push(d);
  }
  return records.sort((a,b) => compare(a.id,b.id));
}
// Content-addressed deterministic full export. No VINs, account IDs or case history.
// SHA-256 is integrity only, NOT a signature or authorization.
export function buildDriverDtcSnapshot(records: PublishedDtc[]) {
  const payload = JSON.stringify({schema:1,records:records.filter(r=>r.audience==='driver').sort((a,b)=>compare(a.id,b.id))});
  return { schema:1, sha256:hash(payload), payload };
}
+params.length);
    if(scope.code){params.push(scope.code.toUpperCase());filters.push('upper(d.code)= publication, description and applicability are from one DB snapshot.
  const rows = await db.query<JoinedRow>(`
    select d.protocol,d.make,d.ecu,d.code,d.title_en,d.title_ru,d.detail_en,d.detail_ru,
      d.source_url,d.source_license,d.review_state,p.content_sha256,p.audience,p.permission_basis,
      a.id as applicability_id,a.vehicle_kind,a.vehicle_make,a.vehicle_model,a.generation,
      a.year_from,a.year_to,a.component_variant,a.system_name,a.evidence_url
    from diagnostic_codes d
    join diagnostic_code_publication p on p.protocol=d.protocol and p.make=d.make and p.ecu=d.ecu and p.code=d.code
    left join diagnostic_code_applicability a on a.protocol=d.protocol and a.make=d.make and a.ecu=d.ecu and a.code=d.code
    where d.review_state='approved'
  `);
  const grouped = new Map<string,{ content:DtcContent; approval:Approval }>();
  for (const r of rows) {
    const id = dtcIdentity(r);
    let g = grouped.get(id);
    if (!g) {
      g = { content:canonicalDtc({...r,applicability:[]}), approval:r };
      grouped.set(id,g);
    }
    if (r.applicability_id !== null) {
      g.content.applicability.push({
        id:r.applicability_id, vehicle_kind:r.vehicle_kind!, vehicle_make:r.vehicle_make!,
        vehicle_model:r.vehicle_model!, generation:r.generation!, year_from:r.year_from,
        year_to:r.year_to, component_variant:r.component_variant!, system_name:r.system_name!,
        evidence_url:r.evidence_url!,
      });
    }
  }
  const records: PublishedDtc[] = [];
  for (const g of grouped.values()) {
    const d = publishedDtc(g.content,g.approval,roles);
    if (d) records.push(d);
  }
  return records.sort((a,b) => compare(a.id,b.id));
}
// Content-addressed deterministic full export. No VINs, account IDs or case history.
// SHA-256 is integrity only, NOT a signature or authorization.
export function buildDriverDtcSnapshot(records: PublishedDtc[]) {
  const payload = JSON.stringify({schema:1,records:records.filter(r=>r.audience==='driver').sort((a,b)=>compare(a.id,b.id))});
  return { schema:1, sha256:hash(payload), payload };
}
+params.length);}
    if(scope.vehicle){
      const n=params.length;
      params.push(scope.vehicle.kind,scope.vehicle.make.toLowerCase(),scope.vehicle.model.toLowerCase());
      filters.push('exists (select 1 from diagnostic_code_applicability v where v.protocol=d.protocol and v.make=d.make and v.ecu=d.ecu and v.code=d.code and v.vehicle_kind= publication, description and applicability are from one DB snapshot.
  const rows = await db.query<JoinedRow>(`
    select d.protocol,d.make,d.ecu,d.code,d.title_en,d.title_ru,d.detail_en,d.detail_ru,
      d.source_url,d.source_license,d.review_state,p.content_sha256,p.audience,p.permission_basis,
      a.id as applicability_id,a.vehicle_kind,a.vehicle_make,a.vehicle_model,a.generation,
      a.year_from,a.year_to,a.component_variant,a.system_name,a.evidence_url
    from diagnostic_codes d
    join diagnostic_code_publication p on p.protocol=d.protocol and p.make=d.make and p.ecu=d.ecu and p.code=d.code
    left join diagnostic_code_applicability a on a.protocol=d.protocol and a.make=d.make and a.ecu=d.ecu and a.code=d.code
    where d.review_state='approved'
  `);
  const grouped = new Map<string,{ content:DtcContent; approval:Approval }>();
  for (const r of rows) {
    const id = dtcIdentity(r);
    let g = grouped.get(id);
    if (!g) {
      g = { content:canonicalDtc({...r,applicability:[]}), approval:r };
      grouped.set(id,g);
    }
    if (r.applicability_id !== null) {
      g.content.applicability.push({
        id:r.applicability_id, vehicle_kind:r.vehicle_kind!, vehicle_make:r.vehicle_make!,
        vehicle_model:r.vehicle_model!, generation:r.generation!, year_from:r.year_from,
        year_to:r.year_to, component_variant:r.component_variant!, system_name:r.system_name!,
        evidence_url:r.evidence_url!,
      });
    }
  }
  const records: PublishedDtc[] = [];
  for (const g of grouped.values()) {
    const d = publishedDtc(g.content,g.approval,roles);
    if (d) records.push(d);
  }
  return records.sort((a,b) => compare(a.id,b.id));
}
// Content-addressed deterministic full export. No VINs, account IDs or case history.
// SHA-256 is integrity only, NOT a signature or authorization.
export function buildDriverDtcSnapshot(records: PublishedDtc[]) {
  const payload = JSON.stringify({schema:1,records:records.filter(r=>r.audience==='driver').sort((a,b)=>compare(a.id,b.id))});
  return { schema:1, sha256:hash(payload), payload };
}
+(n+1)+' and lower(v.vehicle_make)= publication, description and applicability are from one DB snapshot.
  const rows = await db.query<JoinedRow>(`
    select d.protocol,d.make,d.ecu,d.code,d.title_en,d.title_ru,d.detail_en,d.detail_ru,
      d.source_url,d.source_license,d.review_state,p.content_sha256,p.audience,p.permission_basis,
      a.id as applicability_id,a.vehicle_kind,a.vehicle_make,a.vehicle_model,a.generation,
      a.year_from,a.year_to,a.component_variant,a.system_name,a.evidence_url
    from diagnostic_codes d
    join diagnostic_code_publication p on p.protocol=d.protocol and p.make=d.make and p.ecu=d.ecu and p.code=d.code
    left join diagnostic_code_applicability a on a.protocol=d.protocol and a.make=d.make and a.ecu=d.ecu and a.code=d.code
    where d.review_state='approved'
  `);
  const grouped = new Map<string,{ content:DtcContent; approval:Approval }>();
  for (const r of rows) {
    const id = dtcIdentity(r);
    let g = grouped.get(id);
    if (!g) {
      g = { content:canonicalDtc({...r,applicability:[]}), approval:r };
      grouped.set(id,g);
    }
    if (r.applicability_id !== null) {
      g.content.applicability.push({
        id:r.applicability_id, vehicle_kind:r.vehicle_kind!, vehicle_make:r.vehicle_make!,
        vehicle_model:r.vehicle_model!, generation:r.generation!, year_from:r.year_from,
        year_to:r.year_to, component_variant:r.component_variant!, system_name:r.system_name!,
        evidence_url:r.evidence_url!,
      });
    }
  }
  const records: PublishedDtc[] = [];
  for (const g of grouped.values()) {
    const d = publishedDtc(g.content,g.approval,roles);
    if (d) records.push(d);
  }
  return records.sort((a,b) => compare(a.id,b.id));
}
// Content-addressed deterministic full export. No VINs, account IDs or case history.
// SHA-256 is integrity only, NOT a signature or authorization.
export function buildDriverDtcSnapshot(records: PublishedDtc[]) {
  const payload = JSON.stringify({schema:1,records:records.filter(r=>r.audience==='driver').sort((a,b)=>compare(a.id,b.id))});
  return { schema:1, sha256:hash(payload), payload };
}
+(n+2)+' and lower(v.vehicle_model)= publication, description and applicability are from one DB snapshot.
  const rows = await db.query<JoinedRow>(`
    select d.protocol,d.make,d.ecu,d.code,d.title_en,d.title_ru,d.detail_en,d.detail_ru,
      d.source_url,d.source_license,d.review_state,p.content_sha256,p.audience,p.permission_basis,
      a.id as applicability_id,a.vehicle_kind,a.vehicle_make,a.vehicle_model,a.generation,
      a.year_from,a.year_to,a.component_variant,a.system_name,a.evidence_url
    from diagnostic_codes d
    join diagnostic_code_publication p on p.protocol=d.protocol and p.make=d.make and p.ecu=d.ecu and p.code=d.code
    left join diagnostic_code_applicability a on a.protocol=d.protocol and a.make=d.make and a.ecu=d.ecu and a.code=d.code
    where d.review_state='approved'
  `);
  const grouped = new Map<string,{ content:DtcContent; approval:Approval }>();
  for (const r of rows) {
    const id = dtcIdentity(r);
    let g = grouped.get(id);
    if (!g) {
      g = { content:canonicalDtc({...r,applicability:[]}), approval:r };
      grouped.set(id,g);
    }
    if (r.applicability_id !== null) {
      g.content.applicability.push({
        id:r.applicability_id, vehicle_kind:r.vehicle_kind!, vehicle_make:r.vehicle_make!,
        vehicle_model:r.vehicle_model!, generation:r.generation!, year_from:r.year_from,
        year_to:r.year_to, component_variant:r.component_variant!, system_name:r.system_name!,
        evidence_url:r.evidence_url!,
      });
    }
  }
  const records: PublishedDtc[] = [];
  for (const g of grouped.values()) {
    const d = publishedDtc(g.content,g.approval,roles);
    if (d) records.push(d);
  }
  return records.sort((a,b) => compare(a.id,b.id));
}
// Content-addressed deterministic full export. No VINs, account IDs or case history.
// SHA-256 is integrity only, NOT a signature or authorization.
export function buildDriverDtcSnapshot(records: PublishedDtc[]) {
  const payload = JSON.stringify({schema:1,records:records.filter(r=>r.audience==='driver').sort((a,b)=>compare(a.id,b.id))});
  return { schema:1, sha256:hash(payload), payload };
}
+(n+3)+')');
    }
  }
  // One SQL statement: publication, description and applicability are from one DB snapshot.
  const rows = await db.query<JoinedRow>(`
    select d.protocol,d.make,d.ecu,d.code,d.title_en,d.title_ru,d.detail_en,d.detail_ru,
      d.source_url,d.source_license,d.review_state,p.content_sha256,p.audience,p.permission_basis,
      a.id as applicability_id,a.vehicle_kind,a.vehicle_make,a.vehicle_model,a.generation,
      a.year_from,a.year_to,a.component_variant,a.system_name,a.evidence_url
    from diagnostic_codes d
    join diagnostic_code_publication p on p.protocol=d.protocol and p.make=d.make and p.ecu=d.ecu and p.code=d.code
    left join diagnostic_code_applicability a on a.protocol=d.protocol and a.make=d.make and a.ecu=d.ecu and a.code=d.code
    where d.review_state='approved'
  `);
  const grouped = new Map<string,{ content:DtcContent; approval:Approval }>();
  for (const r of rows) {
    const id = dtcIdentity(r);
    let g = grouped.get(id);
    if (!g) {
      g = { content:canonicalDtc({...r,applicability:[]}), approval:r };
      grouped.set(id,g);
    }
    if (r.applicability_id !== null) {
      g.content.applicability.push({
        id:r.applicability_id, vehicle_kind:r.vehicle_kind!, vehicle_make:r.vehicle_make!,
        vehicle_model:r.vehicle_model!, generation:r.generation!, year_from:r.year_from,
        year_to:r.year_to, component_variant:r.component_variant!, system_name:r.system_name!,
        evidence_url:r.evidence_url!,
      });
    }
  }
  const records: PublishedDtc[] = [];
  for (const g of grouped.values()) {
    const d = publishedDtc(g.content,g.approval,roles);
    if (d) records.push(d);
  }
  return records.sort((a,b) => compare(a.id,b.id));
}
// Content-addressed deterministic full export. No VINs, account IDs or case history.
// SHA-256 is integrity only, NOT a signature or authorization.
export function buildDriverDtcSnapshot(records: PublishedDtc[]) {
  const payload = JSON.stringify({schema:1,records:records.filter(r=>r.audience==='driver').sort((a,b)=>compare(a.id,b.id))});
  return { schema:1, sha256:hash(payload), payload };
}
