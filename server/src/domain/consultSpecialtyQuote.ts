import type { Settings } from './defaults.ts';
import { estimate } from './pricing.ts';

// Internal candidate only. The caller must load authenticated scope, an
// approved tariff revision and a persisted server-issued quote, never trust
// request fields for any of those inputs.
export type ConsultScope = Readonly<{ clientId: string; actorId: string; vehicleId: string | null }>;
export type ConsultTariff = Readonly<{
  enabled: boolean;
  revision: string;
  // Canonical specialty IDs and approved amounts in kopecks, not client input.
  specialties: Readonly<Record<string, number>>;
}>;
export type ConsultQuote = Readonly<{
  id: string;
  scope: ConsultScope;
  specialty: string;
  tariffRevision: string;
  total: number;
  issuedAt: number;
  expiresAt: number;
}>;
export type ConsultConsent = Readonly<{
  quoteId: string;
  specialty: string;
  tariffRevision: string;
  total: number;
  accepted: true;
}>;

function amount(pricing: Settings['pricing'], tariff: ConsultTariff, specialty: string): number | null {
  if (!tariff.enabled || !tariff.revision.trim() ||
      !Object.prototype.hasOwnProperty.call(tariff.specialties, specialty)) return null;
  const price = tariff.specialties[specialty];
  if (!Number.isSafeInteger(price) || price <= 0) return null;
  // Reuse the fixed-price consultation estimate; no trip, zone, night,
  // hourly rate or new client fee. Do not mutate canonical settings.
  return estimate({ ...pricing, consult: { ...pricing.consult, price } }, {
    service: 'consult', tier: 'eco', zoneId: 'phone', night: false, group: false,
  }).callOut;
}

function validScope(scope: ConsultScope): boolean {
  return !!scope.clientId.trim() && !!scope.actorId.trim() &&
    (scope.vehicleId === null || !!scope.vehicleId.trim());
}
function sameScope(a: ConsultScope, b: ConsultScope): boolean {
  return a.clientId === b.clientId && a.actorId === b.actorId && a.vehicleId === b.vehicleId;
}

export function issueConsultSpecialtyQuote(input: {
  id: string; scope: ConsultScope; specialty: string;
  pricing: Settings['pricing']; tariff: ConsultTariff; now: number; ttlMs: number;
}): ConsultQuote | null {
  const { id, scope, specialty, pricing, tariff, now, ttlMs } = input;
  if (!id.trim() || !validScope(scope) || !specialty.trim() ||
      !Number.isSafeInteger(now) || now < 0 ||
      !Number.isSafeInteger(ttlMs) || ttlMs <= 0 ||
      !Number.isSafeInteger(now + ttlMs)) return null;
  const total = amount(pricing, tariff, specialty);
  if (total === null) return null;
  return { id, scope: { ...scope }, specialty, tariffRevision: tariff.revision,
    total, issuedAt: now, expiresAt: now + ttlMs };
}

export function validateConsultSpecialtyConsent(input: {
  // quote: exact original, trusted server storage; consent: untrusted request.
  quote: ConsultQuote; consent: ConsultConsent; scope: ConsultScope;
  pricing: Settings['pricing']; tariff: ConsultTariff; now: number;
}): 'accepted' | 'requote' {
  const { quote, consent, scope, pricing, tariff, now } = input;
  if (!validScope(scope) || !sameScope(scope, quote.scope) ||
      !Number.isSafeInteger(now) || !Number.isSafeInteger(quote.issuedAt) ||
      !Number.isSafeInteger(quote.expiresAt) || quote.issuedAt < 0 ||
      now < quote.issuedAt || now >= quote.expiresAt ||
      consent.accepted !== true || consent.quoteId !== quote.id ||
      consent.specialty !== quote.specialty || consent.tariffRevision !== quote.tariffRevision ||
      consent.total !== quote.total || tariff.revision !== quote.tariffRevision) return 'requote';
  const current = amount(pricing, tariff, quote.specialty);
  return current !== null && current === quote.total ? 'accepted' : 'requote';
}
