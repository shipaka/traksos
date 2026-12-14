import test from 'node:test';
import assert from 'node:assert/strict';
import { Router } from '../src/http/router.ts';
import { searchSpecialFieldReview,registerSpecialFieldReviewRoutes,searchSpecialFieldBasic,searchSpecialFieldBasicForRoles,registerSpecialFieldBasicRoutes } from '../src/http/specialFieldReviewRoutes.ts';

const path='/api/admin/mini-research/special-field-cards';
const search=(q:string)=>searchSpecialFieldReview(['admin'],new URLSearchParams(q));
test('review route is disabled by default and admin-only when enabled',()=>{
  const router=new Router();
  registerSpecialFieldReviewRoutes(router);
  assert.equal(router.match('GET',path),null);
  registerSpecialFieldReviewRoutes(router,true);
  assert.deepEqual(router.match('GET',path)?.route.auth,['admin']);
  assert.equal(router.match('GET','/api/mini/special-field-cards'),null);
  for(const roles of [[],['master'],['service'],['moderator'],['client'],['driver']])
    assert.throws(()=>searchSpecialFieldReview(roles,new URLSearchParams('query=FU6')),{status:403});
});
test('returns editorial metadata only, never full material or applicability promise',()=>{
  const r=search('query=Goodeng+GS420-LS+FU6&year=2023');
  assert.equal(r.publication,'research_only');
  assert.equal(r.records.length,1);
  const row=r.records[0];
  assert.equal(row.status,'editorial-pending');
  assert.equal(row.sourceIssue,1696);
  assert.match(row.scopeNote,/одной установке/);
  for(const key of ['aliases','cardPath','figurePath','body','figure','approved'])
    assert.equal(Object.hasOwn(row,key),false);
  assert.equal(search('query=L4&model=GS320-LS').records.length,0);
  assert.equal(search('query=FU60').records.length,0);
  assert.equal(search('query=FU6&year=2024').records.length,0);
});
test('rejects unknown, repeated, empty or malformed parameters',()=>{
  for(const q of ['', 'query=', 'query=FU6&query=L4', 'query=FU6&year=23',
    'query=FU6&year=2200','query=FU6&year=2023&year=2024',
    'query=FU6&role=admin','query=FU6&path=/etc/passwd','query=%00FU6',
    'query=FU6&make=%20Goodeng','query='+ 'x'.repeat(201)])
    assert.throws(()=>search(q),{status:400});
});

test('basic field observations are available to professional web roles without exposing editorial materials',()=>{
  const router=new Router();registerSpecialFieldBasicRoutes(router);
  assert.equal(router.match('GET','/api/techbase/special-field-cards')?.route.auth,true);
  for(const roles of [[],['client'],['driver'],['tow']])
    assert.throws(()=>searchSpecialFieldBasicForRoles(roles,new URLSearchParams('query=FU6')),{status:403});
  for(const role of ['master','service','admin','moderator']){
    const r=searchSpecialFieldBasicForRoles([role],new URLSearchParams('query=Goodeng+GS420-LS+FU6&year=2023'));
    assert.equal(r.publication,'basic_field_observations');
    assert.equal(r.records.length,1);
    const row=r.records[0];
    assert.equal(row.status,'field_observation');
    assert.equal(row.fullGuidanceAvailable,false);
    assert.deepEqual(row.consumers,['Передний стеклоочиститель','Задний стеклоочиститель','Омыватель','Верхний плафон кабины']);
    assert.equal(row.ratingA,15);
    assert.match(row.powerNote,/выключенном переключателе/);
    assert.match(row.scopeNote,/одной установке/);
    for(const key of ['aliases','cardPath','figurePath','body','figure','repair','sourceIssue'])
      assert.equal(Object.hasOwn(row,key),false);
  }
  for(const query of ['query=FU60','query=FU6&year=2024','query=FU6&model=GS320-LS'])
    assert.equal(searchSpecialFieldBasic(new URLSearchParams(query)).records.length,0);
  assert.throws(()=>searchSpecialFieldBasic(new URLSearchParams('query=FU6&role=admin')),{status:400});
});
