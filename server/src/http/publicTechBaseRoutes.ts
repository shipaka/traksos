import { techBaseIllustratedVersionForRoles } from '../domain/techbase.ts';
import { notFound, type Ctx, type Router } from './router.ts';

// Opt in each original graphic separately: a default master illustration
// never becomes public just because the text is in the pilot.
const publicActrosSketches: Readonly<Record<string,string>> = Object.freeze({
  'mercedes-actros-mp4-powershift-a5-tcm':'actros-963-715-a5',
  'mercedes-actros-mp4-powershift-y900-positioner':'actros-963-715-y900',
  'mercedes-actros-mp4-powershift-b505-oil-temperature':'actros-963-715-b505',
  'mercedes-actros-mp4-ebs-front-wheel-speed':'actros-963-ebs-front',
  'mercedes-actros-mp4-ebs-rear-wheel-speed':'actros-963-ebs-rear',
  'mercedes-actros-mp4-ebs-front-axle-modulator':'actros-963-ebs-front-modulator',
  'mercedes-actros-mp4-ebs-rear-axle-modulator':'actros-963-ebs-rear-modulator',
  'mercedes-actros-mp4-air-suspension-a26-clcs':'actros-9634-a26',
  'mercedes-actros-mp4-air-suspension-b19-front-pressure':'actros-body-air-front',
  'mercedes-actros-mp4-air-suspension-b20-b21-drive-pressure':'actros-body-air-bellows',
  'mercedes-actros-mp4-air-suspension-b24-b25-drive-height':'actros-body-air-level',
  'mercedes-actros-mp4-eapu-b1d-knorr-location':'actros-9634-eapu-knorr',
});

type PublicRelease = { id: string; version: 'r1'; codes: readonly string[]; searchAs: readonly string[]; illustrationLabel: string; editionWarning?: string };

// A public release is separate from master-catalog approval and opts in an
// exact ID and revision. An approved master card is NOT public by default.
const isuzu: PublicRelease = {
  id: 'isuzu-n-4hk1-nox-v1403', version: 'r1', codes: ['U029D'], searchAs: ['исузу'],
  illustrationLabel: 'Связь датчика с блоком, не схема прокладки жгута.',
};

const actrosIds = [
  'mercedes-actros-mp4-powershift-a5-tcm',
  'mercedes-actros-mp4-powershift-y900-positioner',
  'mercedes-actros-mp4-powershift-b505-oil-temperature',
  'mercedes-actros-mp4-ebs-front-wheel-speed',
  'mercedes-actros-mp4-ebs-rear-wheel-speed',
  'mercedes-actros-mp4-ebs-front-axle-modulator',
  'mercedes-actros-mp4-ebs-rear-axle-modulator',
  'mercedes-actros-mp4-powertrain-a3-cpc',
  'mercedes-actros-mp4-powertrain-a4-mcm',
  'mercedes-actros-mp4-powertrain-a60-euro6',
  'mercedes-actros-mp4-powertrain-a60-euro5-eev',
  'mercedes-actros-mp4-air-suspension-a26-clcs',
  'mercedes-actros-mp4-air-suspension-b19-front-pressure',
  'mercedes-actros-mp4-air-suspension-b20-b21-drive-pressure',
  'mercedes-actros-mp4-air-suspension-b24-b25-drive-height',
  'mercedes-actros-mp4-eapu-b1d-knorr-location',
] as const;

const releases: readonly PublicRelease[] = [isuzu, ...actrosIds.map((id): PublicRelease => ({
  id, version: 'r1', codes: [], searchAs: ['актрос', '963'],
  illustrationLabel: 'Расположение или связь узлов. Не распиновка, не схема жгута и не инструкция ремонта.',
  editionWarning: id.startsWith('mercedes-actros-mp4-powertrain-')
    ? 'Один год выпуска не подтверждает исполнение: сверьте модель 963 и маркировку узла.'
    : undefined,
}))];

function publicCard(release: PublicRelease) {
  const card = techBaseIllustratedVersionForRoles(['master'], 'master', release.id, release.version);
  if (!card || card.illustratedMaterial.status !== 'approved' || !card.illustratedMaterial.notes) return null;
  const { purpose, placement, checks } = card.illustratedMaterial.notes;
  const approvedSketch = publicActrosSketches[release.id];
  const sketch = card.illustratedMaterial.placementSketch;
  return {
    id: release.id, version: release.version, title: card.title, make: card.vehicleMake,
    models: card.models, yearFrom: card.modelYearFrom, yearTo: card.modelYearTo,
    system: card.system, codes: release.codes,
    applicability: release.editionWarning ? card.warning + ' ' + release.editionWarning : card.warning,
    description: purpose, location: placement, firstChecks: checks,
    illustrationLabel: release.illustrationLabel,
    diagram: [...card.illustratedMaterial.path],
    ...(release.version === 'r1' && approvedSketch && sketch === approvedSketch ? { placementSketch: sketch } : {}),
  };
}

function words(value: string) {
  return value.toLowerCase().replace(/ё/g,'е').match(/[a-zа-я0-9]+/g) ?? [];
}

// Only a standalone plausible year plus a recognized make/model clue is a
// vehicle scope. Keep short model identifiers and explicitly named fault
// codes literal; never turn a DTC or several proposed years into fitment.
export function parsePublicTechBaseSearch(raw: string, vehicleWords: readonly string[], codes: readonly string[]) {
  const terms = words(raw);
  const literal = { terms, year: undefined, ambiguous: false };
  if (!terms.some(term => /[a-zа-я]/.test(term) && vehicleWords.includes(term))) return literal;
  if (terms.some(term => /^(?:dtc|spn|fmi|mid|pid|sid|psid|код|коды|codes?|ошибка|ошибки)$/.test(term))) return literal;
  const knownCodes = new Set(codes.flatMap(words));
  const standaloneYear = /(^|[\s(])((?:19[89]|20)\d{2})(?=$|[\s),])/g;
  const years = [...new Set([...raw.matchAll(standaloneYear)]
    .map(match => match[2]).filter(term => !knownCodes.has(term)))];
  if (years.length > 1) return { terms, year: undefined, ambiguous: true };
  if (years.length === 0) return literal;
  const unscopedText = raw.replace(standaloneYear, (full, prefix, value) => value === years[0] ? prefix : full);
  return { terms: words(unscopedText), year: Number(years[0]), ambiguous: false };
}

export function registerPublicTechBaseRoutes(r: Router) {
  r.get('/api/public/techbase', false, (c: Ctx) => {
    const query = (c.query.get('q') ?? '').slice(0, 100);
    const cards = releases.flatMap(release => {
      const card = publicCard(release);
      if (!card) return [];
      const { id, version, title, make, models, yearFrom, yearTo, system, codes } = card;
      const vehicleWords = words([make, ...models, ...release.searchAs].join(' '));
      const { terms, year, ambiguous } = parsePublicTechBaseSearch(query, vehicleWords, codes);
      if (ambiguous || (year !== undefined &&
           (yearFrom === undefined || year < yearFrom || (yearTo !== undefined && year > yearTo)))) return [];
      // Missing upper bound leaves a candidate, not proof of vehicle fit.
      // The exact read retains the editorial warning on every such card.
      const haystack = words([title, make, ...models, yearFrom, yearTo, system, ...codes, ...release.searchAs].join(' '));
      return terms.every(word => haystack.some(term => term.includes(word)))
        ? [{ id, version, title, make, models, yearFrom, yearTo, system, codes }]
        : [];
    });
    return { cards };
  });
  r.get('/api/public/techbase/materials/:id/:version', false, (c: Ctx) => {
    const release = releases.find(({ id, version }) => id === c.params.id && version === c.params.version);
    const card = release && publicCard(release);
    if (!card) throw notFound('Материал этой версии не опубликован');
    return card;
  });
}
