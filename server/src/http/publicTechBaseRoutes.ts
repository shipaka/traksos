import { techBaseIllustratedVersionForRoles } from '../domain/techbase.ts';
import { notFound, type Ctx, type Router } from './router.ts';

// Public approval is separate from master-catalog approval and pinned to the
// reviewed revision. New or updated master materials are private by default.
const pilot = {
  id: 'isuzu-n-4hk1-nox-v1403',
  version: 'r1',
  codes: ['U029D'],
  illustrationLabel: 'Связь датчика с блоком, не схема прокладки жгута.',
} as const;

function publicPilotCard() {
  const card = techBaseIllustratedVersionForRoles(['master'], 'master', pilot.id, pilot.version);
  if (!card || card.illustratedMaterial.status !== 'approved' || !card.illustratedMaterial.notes) return null;
  const { purpose, placement, checks } = card.illustratedMaterial.notes;
  return {
    id: pilot.id, version: pilot.version, title: card.title, make: card.vehicleMake,
    models: card.models, yearFrom: card.modelYearFrom, yearTo: card.modelYearTo,
    system: card.system, codes: pilot.codes, applicability: card.warning,
    description: purpose, location: placement, firstChecks: checks,
    illustrationLabel: pilot.illustrationLabel,
    diagram: [...card.illustratedMaterial.path],
  };
}

export function registerPublicTechBaseRoutes(r: Router) {
  r.get('/api/public/techbase', false, (c: Ctx) => {
    const q = (c.query.get('q') ?? '').slice(0, 100).trim().toLowerCase();
    const card = publicPilotCard();
    if (!card) return { cards: [] };
    const { id, version, title, make, models, yearFrom, yearTo, system, codes } = card;
    const haystack = [title, make, ...models, yearFrom, yearTo, system, ...codes, 'исузу'].join(' ').toLowerCase();
    return { cards: q.split(/\s+/).every(word => haystack.includes(word))
      ? [{ id, version, title, make, models, yearFrom, yearTo, system, codes }]
      : [] };
  });
  r.get('/api/public/techbase/materials/:id/:version', false, (c: Ctx) => {
    if (c.params.id !== pilot.id || c.params.version !== pilot.version) throw notFound('Материал этой версии не опубликован');
    const card = publicPilotCard();
    if (!card) throw notFound('Материал этой версии не опубликован');
    return card;
  });
}
