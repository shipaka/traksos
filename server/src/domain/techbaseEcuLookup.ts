import { techBaseForRoles, type TechDocument } from './techbase.ts';

/** References are approved server-side catalogue metadata, not client assertions.
 * An identifier match is not a finding of vehicle or hardware compatibility. */
export type EcuReference = {
  documentId: string;
  manufacturer: string;
  partNumber: string;
  aliases: readonly string[];
  revision: string;
  evidenceReference: string;
  reviewedOn: string;
};
export type EcuQuery = { manufacturer: string; partNumber: string; revision?: string };
export type EcuIndex = { coverage: 'partial' | 'unavailable'; references: readonly EcuReference[] };
export type EcuCandidate = {
  document: TechDocument;
  manufacturer: string;
  partNumber: string;
  revision: string;
  match: 'exact' | 'alias';
  evidenceReference: string;
  reviewedOn: string;
};
export type EcuLookupResult = {
  status: 'unavailable' | 'unknown' | 'ambiguous' | 'revision_required' | 'identifier_match';
  compatibility: 'unknown';
  coverage: EcuIndex['coverage'];
  candidates: EcuCandidate[];
};

/** Preserve punctuation and leading zeros. Never transliterate, strip suffixes,
 * use substring matching or infer manufacturer from the number. */
export function normalizeEcuIdentifier(value: string): string | null {
  if (typeof value !== 'string' || value.length > 80 || !/^[ A-Za-z0-9._/-]+$/.test(value)) return null;
  const normalized = value.trim().replace(/ +/g, ' ').toUpperCase();
  return /[A-Z0-9]/.test(normalized) ? normalized : null;
}
export function lookupEcu(query: EcuQuery, index: EcuIndex, roles: readonly string[]): EcuLookupResult {
  const docs = new Map(techBaseForRoles(roles, 'master').map(doc => [doc.id, doc]));
  const make = normalizeEcuIdentifier(query.manufacturer);
  const number = normalizeEcuIdentifier(query.partNumber);
  const revision = query.revision === undefined ? undefined : normalizeEcuIdentifier(query.revision);
  const result = (status: EcuLookupResult['status'], candidates: EcuCandidate[] = []): EcuLookupResult =>
    ({ status, compatibility: 'unknown', coverage: index.coverage, candidates });
  if (!make || !number || revision === null) throw new RangeError('invalid_ecu_query');
  if (index.coverage !== 'partial' || !docs.size) return result('unavailable');
  const matches: EcuCandidate[] = [];
  for (const ref of index.references) {
    const doc = docs.get(ref.documentId);
    if (!doc || doc.kind !== 'component' || !doc.componentMake ||
      normalizeEcuIdentifier(doc.componentMake) !== make ||
      normalizeEcuIdentifier(ref.manufacturer) !== make) continue;
    const canonical = normalizeEcuIdentifier(ref.partNumber);
    const refRevision = normalizeEcuIdentifier(ref.revision);
    if (!canonical || !refRevision || !ref.evidenceReference.trim() ||
        ref.evidenceReference.length > 240 || !/^\d{4}-\d{2}-\d{2}$/.test(ref.reviewedOn)) continue;
    const exact = canonical === number;
    if (!exact && !ref.aliases.some(alias => normalizeEcuIdentifier(alias) === number)) continue;
    if (revision !== undefined && refRevision !== revision) continue;
    matches.push({ document: doc, manufacturer: doc.componentMake, partNumber: canonical,
      revision: refRevision, match: exact ? 'exact' : 'alias',
      evidenceReference: ref.evidenceReference, reviewedOn: ref.reviewedOn });
  }
  if (!matches.length) return result('unknown');
  // Do not prefer an exact hit over an alias collision. Distinct documents may
  // legitimately refer to one exact hardware identifier/revision.
  const identities = new Set(matches.map(m => JSON.stringify([m.partNumber, m.revision])));
  if (matches.length > 50 || identities.size > 1) return result('ambiguous');
  const unique = new Map<string, EcuCandidate>();
  for (const match of matches) {
    const prior = unique.get(match.document.id);
    // Duplicate metadata with conflicting evidence is not silently selected.
    if (prior && JSON.stringify(prior) !== JSON.stringify(match)) return result('ambiguous');
    unique.set(match.document.id, match);
  }
  const candidates = [...unique.values()].sort((a,b) => a.document.id.localeCompare(b.document.id));
  return result(revision === undefined ? 'revision_required' : 'identifier_match', candidates);
}
