import { test } from 'node:test';
import assert from 'node:assert/strict';
import { destinationActions } from '../../web/src/screens/destinationPoint.ts';

test('valid numeric and decimal coordinates produce stable destination links', () => {
  const d = destinationActions({lat:' 59.9386 ',lng:'30.3141',name:'КПП 2',address:'  Промзона  '});
  assert.ok(d);
  assert.equal(d.coordinates,'59.938600, 30.314100');
  assert.equal(d.mapsUrl,'https://yandex.ru/maps/?rtext=~59.9386,30.3141&rtt=auto');
  assert.equal(d.geoUrl,'geo:59.9386,30.3141?q=59.9386,30.3141');
  assert.equal(d.shareText,'КПП 2\nПромзона\nКоординаты: 59.938600, 30.314100');
});

test('zero, negative coordinates and boundaries remain valid', () => {
  assert.equal(destinationActions({lat:0,lng:0})?.coordinates,'0.000000, 0.000000');
  assert.equal(destinationActions({lat:-90,lng:180})?.coordinates,'-90.000000, 180.000000');
  assert.ok(destinationActions({lat:'+90',lng:'-180'}));
});

test('malformed, incomplete and out-of-range points never produce links', () => {
  for (const lat of [null,undefined,'',' ','0x10','0b10','NaN','Infinity','1e2','59,9','90&x=1',NaN,Infinity,-91,91]) {
    assert.equal(destinationActions({lat,lng:30}),null,String(lat));
  }
  for (const lng of [null,'','0x10',181,-181,Infinity]) assert.equal(destinationActions({lat:59,lng}),null);
});

test('a point without postal address remains shareable', () => {
  const d = destinationActions({lat:59,lng:30,address:'   ',name:'КПП'});
  assert.equal(d?.address,'');
  assert.equal(d?.shareText,'КПП\nКоординаты: 59.000000, 30.000000');
});

test('labels cannot become navigation URL parameters', () => {
  const d = destinationActions({lat:59,lng:30,address:'&rtt=unknown',name:'https://example.invalid'});
  assert.equal(d?.mapsUrl,'https://yandex.ru/maps/?rtext=~59,30&rtt=auto');
  assert.equal(d?.geoUrl,'geo:59,30?q=59,30');
});
