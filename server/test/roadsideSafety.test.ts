import test from 'node:test';
import assert from 'node:assert/strict';
import { showRoadsideSafety, roadsideEmergency, roadsideSteps } from '../../web/src/screens/roadsideSafety.ts';

test('roadside guide is scoped to customer and driver working routes', () => {
  for (const role of ['owner','driver','client']) {
    for (const page of ['', 'sos','new','order','orders']) assert.equal(showRoadsideSafety(role,page),true);
    for (const page of ['admin','shop','profile','insurance','help']) assert.equal(showRoadsideSafety(role,page),false);
  }
  for (const role of ['master','tow','service','admin','moderator','insurer','']) assert.equal(showRoadsideSafety(role,'sos'),false);
});
test('roadside emergency link is static and clearly scoped to Russia', () => {
  assert.deepEqual(roadsideEmergency,{region:'Россия',number:'112',href:'tel:112'});
  assert.equal(roadsideSteps.length,5);
  assert.equal(new Set(roadsideSteps.map(s=>s.title)).size,roadsideSteps.length);
  assert.match(roadsideSteps.map(s=>s.text).join(' '), /не заменяет экстренный вызов/);
  assert.match(roadsideSteps.map(s=>s.text).join(' '), /не означает, что мастер вызван/);
});
