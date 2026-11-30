import test from 'node:test';
import assert from 'node:assert/strict';
import { showRoadsideSafety, roadsideSafetyPlacement, roadsideEmergency, roadsideSteps } from '../../web/src/screens/roadsideSafety.ts';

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

test('shared SOS has exactly one entry and mobile order form does not depend on contextual shell', () => {
  for (const mobile of [false,true]) assert.equal(roadsideSafetyPlacement('sos',mobile),'inline');
  assert.equal(roadsideSafetyPlacement('new',true),'inline');
  assert.equal(roadsideSafetyPlacement('new',false),'context');
  for (const page of ['', 'order','orders']) {
    assert.equal(roadsideSafetyPlacement(page,false),'context');
    assert.equal(roadsideSafetyPlacement(page,true),null);
  }
  for (const page of ['shop','admin','help','profile']) {
    assert.equal(roadsideSafetyPlacement(page,false),null);
    assert.equal(roadsideSafetyPlacement(page,true),null);
  }
});
