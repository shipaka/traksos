import assert from 'node:assert/strict';
import test from 'node:test';
import { Router, type Ctx } from '../src/http/router.ts';
import { parsePublicTechBaseSearch, registerPublicTechBaseRoutes } from '../src/http/publicTechBaseRoutes.ts';
import { techBaseIllustratedVersionForRoles } from '../src/domain/techbase.ts';

const router = new Router();
registerPublicTechBaseRoutes(router);
const root = '/api/public/techbase';
const path = root + '/materials/';
const isuzu = 'isuzu-n-4hk1-nox-v1403';
const maz = 'maz-dch8167-1-can-reference';

function guestGet<T = unknown>(url: string): T {
  const request = new URL(url, 'http://localhost');
  const match = router.match('GET', request.pathname);
  assert.ok(match);
  assert.equal(match.route.auth, false);
  return match.route.handler({ params: match.params, query: request.searchParams, user: null } as Ctx) as T;
}

type PublicList = { cards: { id: string }[] };
type PublicCard = { applicability: string; description: string; diagram: string[]; placementSketch?: string };

test('guest search finds the reviewed Isuzu code and does not index master catalogue', () => {
  for (const q of ['Isuzu 2011', 'U029D', 'исузу']) {
    assert.deepEqual(guestGet<PublicList>(root + '?q=' + encodeURIComponent(q)).cards.map((a: { id: string }) => a.id), [isuzu]);
  }
  assert.equal(guestGet<PublicList>(root + '?q=Actros').cards.length, 16);
  assert.equal(guestGet<PublicList>(root).cards.length, 17);
  for (const [q, count] of [['Actros 963 PowerShift', 3], ['актрос 963 ABS/EBS', 4], ['Actros 963 CPC', 1], ['Actros MP3', 0], ['Actros 963 2020', 16]] as const) {
    assert.equal(guestGet<PublicList>(root + '?q=' + encodeURIComponent(q)).cards.length, count, q);
  }
  assert.deepEqual(guestGet<PublicList>(root + '?q=%D0%9C%D0%90%D0%97&audience=master').cards, []);
});

test('public card is a narrow existing material DTO and version is exact', () => {
  const publicCard = guestGet<PublicCard>(path + isuzu + '/r1');
  assert.match(publicCard.applicability, /4HK1/);
  assert.match(publicCard.description, /U029D/);
  assert.equal(publicCard.diagram.length, 3);
  assert.deepEqual(Object.keys(publicCard).sort(), [
    'applicability','codes','description','diagram','firstChecks','id','illustrationLabel','location',
    'make','models','system','title','version','yearFrom','yearTo',
  ]);
  assert.doesNotMatch(JSON.stringify(publicCard), /https?:|source_url|relatedDtc|permission_basis|article/);
  for (const v of [isuzu + '/r2', isuzu + '/draft', 'pending/r1', maz + '/r1?audience=master']) {
    assert.throws(() => guestGet(path + v), { status: 404 });
  }
  assert.equal(router.match('POST', path + isuzu + '/r1'), null);
});

test('master assignment and ordinary role policies are not changed by the guest pilot', () => {
  assert.ok(techBaseIllustratedVersionForRoles(['master'], 'master', maz, 'r1'));
  assert.equal(techBaseIllustratedVersionForRoles(['client'], 'master', maz, 'r1'), null);
  assert.equal(techBaseIllustratedVersionForRoles([], 'master', isuzu, 'r1'), null);
  for (const other of ['/api/techbase/dtc','/api/techbase/orders/1/materials','/api/mini/techbase/materials/' + maz + '/r1']) {
    assert.equal(router.match('GET', other), null);
  }
});

test('all and only the seventeen explicit public releases, protected sources and draft data stay private', () => {
  const ids = guestGet<PublicList>(root).cards.map(x=>x.id);
  assert.deepEqual(ids, [isuzu,
    'mercedes-actros-mp4-powershift-a5-tcm','mercedes-actros-mp4-powershift-y900-positioner','mercedes-actros-mp4-powershift-b505-oil-temperature',
    'mercedes-actros-mp4-ebs-front-wheel-speed','mercedes-actros-mp4-ebs-rear-wheel-speed',
    'mercedes-actros-mp4-ebs-front-axle-modulator','mercedes-actros-mp4-ebs-rear-axle-modulator',
    'mercedes-actros-mp4-powertrain-a3-cpc','mercedes-actros-mp4-powertrain-a4-mcm',
    'mercedes-actros-mp4-powertrain-a60-euro6','mercedes-actros-mp4-powertrain-a60-euro5-eev',
    'mercedes-actros-mp4-air-suspension-a26-clcs',
    'mercedes-actros-mp4-air-suspension-b19-front-pressure',
    'mercedes-actros-mp4-air-suspension-b20-b21-drive-pressure',
    'mercedes-actros-mp4-air-suspension-b24-b25-drive-height',
    'mercedes-actros-mp4-eapu-b1d-knorr-location',
  ]);
  for (const id of ids.slice(1)) {
    const card = guestGet<PublicCard>(path + id + '/r1');
    assert.match(card.applicability, /963/);
    assert.match(card.applicability, /год выпуска не подтверждает исполнение|По одному 2013 году исполнение не выбирать|не подтверждает комплектацию|только при совпадении исполнения/i);
    assert.equal(card.diagram.length, 3);
    assert.doesNotMatch(JSON.stringify(card), /https?:|source_url|relatedDtc|permission_basis|article/);
    assert.throws(() => guestGet(path + id + '/r2'), { status: 404 });
  }
  for (const id of ['mercedes-actros-mp4-dtc-candidate', 'mercedes-actros-mp3-body-bm', maz]) {
    assert.throws(() => guestGet(path + id + '/r1'), { status: 404 });
  }
});

test('standalone model/year search scopes known bounds without claiming fit', () => {
  for (const [query, count] of [
    ['Actros 2013', 16], ['актрос 963 2013 PowerShift', 3], ['Actros 963 2013 CPC', 1],
    ['Actros 2010', 0], ['Actros 2013 2014', 0], ['Actros 2013–2014', 0],
    ['Actros 2013 MP3', 0], ['Isuzu 2011 U029D', 1], ['Isuzu 2012 U029D', 0], ['U029D', 1],
  ] as const) {
    assert.equal(guestGet<PublicList>(root + '?q=' + encodeURIComponent(query)).cards.length, count, query);
  }
  const a5 = guestGet<PublicCard>(path + 'mercedes-actros-mp4-powershift-a5-tcm/r1');
  assert.match(a5.applicability, /По одному 2013 году исполнение не выбирать/);
});

test('year detection preserves fault codes and model numbers as query text', () => {
  const vehicle = ['actros','963'];
  for (const [input, codes, terms] of [
    ['2013', [], ['2013']],
    ['Actros 963 U029D', [], ['actros','963','u029d']],
    ['Actros SPN 2013', [], ['actros','spn','2013']],
    ['Actros 2013', ['2013'], ['actros','2013']],
    ['Actros U-2013', [], ['actros','u','2013']],
  ] as const) {
    assert.deepEqual(parsePublicTechBaseSearch(input, vehicle, codes), { terms, year: undefined, ambiguous: false });
  }
  assert.deepEqual(parsePublicTechBaseSearch('Actros 2013 U-2013', vehicle, []),
    { terms: ['actros','u','2013'], year: 2013, ambiguous: false });
  assert.deepEqual(parsePublicTechBaseSearch('Actros 963 (2013) CPC', vehicle, []),
    { terms: ['actros','963','cpc'], year: 2013, ambiguous: false });
});

test('twelve guest Actros cards opt in the exact safe physical graphic only on r1', () => {
  const visual = ['powershift-a5-tcm','powershift-y900-positioner','powershift-b505-oil-temperature',
    'ebs-front-wheel-speed','ebs-rear-wheel-speed','ebs-front-axle-modulator','ebs-rear-axle-modulator',
    'air-suspension-a26-clcs',
    'air-suspension-b19-front-pressure',
    'air-suspension-b20-b21-drive-pressure',
    'air-suspension-b24-b25-drive-height',
    'eapu-b1d-knorr-location',
  ];
  const expected = ['actros-963-715-a5','actros-963-715-y900','actros-963-715-b505',
    'actros-963-ebs-front','actros-963-ebs-rear','actros-963-ebs-front-modulator','actros-963-ebs-rear-modulator',
    'actros-9634-a26',
    'actros-body-air-front',
    'actros-body-air-bellows',
    'actros-body-air-level',
    'actros-9634-eapu-knorr',
  ];
  const ids = visual.map(s => 'mercedes-actros-mp4-' + s);
  const publicIndex = guestGet<PublicList>(root + '?q=Actros+2013').cards;
  assert.equal(publicIndex.length, 16);
  assert.ok(publicIndex.every(card => !Object.hasOwn(card,'placementSketch')));
  for (const [i,id] of ids.entries()) {
    const card = guestGet<PublicCard>(path + id + '/r1');
    assert.equal(card.placementSketch,expected[i]);
    assert.doesNotMatch(JSON.stringify(card),/https?:|source_url|relatedDtc|permission_basis|article/);
    assert.throws(() => guestGet(path + id + '/r2'), {status:404});
  }
  for(const entry of publicIndex.filter(entry=>!ids.includes(entry.id))) {
    assert.equal(guestGet<PublicCard>(path+entry.id+'/r1').placementSketch,undefined);
  }
  for(const id of ['mercedes-actros-mp4-eapu-variants','mercedes-actros-mp4-cab-frame-a2-cgw','mercedes-actros-mp4-cab-frame-a7-sca','mercedes-actros-mp4-cab-frame-a8-sch','mercedes-actros-mp4-cabin-interface-a1-icuc']) {
    assert.throws(() => guestGet(path + id + '/r1'), {status:404});
  }
});

test('added guest chassis drawings stay in their exact scope, not the EBS group', () => {
  const a26=guestGet<PublicCard & {system:string}>(path+'mercedes-actros-mp4-air-suspension-a26-clcs/r1');
  assert.equal(a26.system,'Пневмоподвеска · уровень рамы');
  assert.match(a26.description,/Не путать с модулятором EBS/);
  const eapu=guestGet<PublicCard & {system:string}>(path+'mercedes-actros-mp4-eapu-b1d-knorr-location/r1');
  assert.equal(eapu.system,'Пневмосистема · подготовка воздуха');
  assert.match(eapu.applicability,/B1D/);
  assert.deepEqual(guestGet<PublicList>(root+'?q=Actros+2013+CGW').cards,[]);
});
