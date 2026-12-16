import { test } from 'node:test';
import assert from 'node:assert/strict';
import { destinationActions,addressMapLinks,externalNavigationProps,createDestinationActionGuard } from '../../web/src/screens/destinationPoint.ts';
import {readOrderGps,requiresPointConfirmation,sameOrderAddress,validRoadKm} from '../../web/src/screens/orderLocationInput.ts';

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

test('approximate and malformed GPS fixes cannot be passed as precise positions',()=>{
  const precise=readOrderGps({latitude:59.9,longitude:30.3,accuracy:25});
  assert.ok(precise);assert.equal(requiresPointConfirmation(precise),false);
  const coarse=readOrderGps({latitude:59.9,longitude:30.3,accuracy:4000});
  assert.ok(coarse);assert.equal(requiresPointConfirmation(coarse),true);
  assert.equal(readOrderGps({latitude:91,longitude:30,accuracy:10}),null);
  assert.equal(readOrderGps({latitude:59,longitude:30,accuracy:NaN}),null);
  assert.equal(sameOrderAddress('Адрес  1','Адрес 1 '),true);
  assert.equal(sameOrderAddress('Адрес 1','Адрес 2'),false);
});
test('road kilometer accepts bounded optional decimal values',()=>{
  for(const value of ['', '0','87,5','15000','15000.0'])assert.equal(validRoadKm(value),true,value);
  for(const value of ['15001','-1','1.25','NaN','1e2'])assert.equal(validRoadKm(value),false,value);
});
test('address search is distinct from route and native navigation never requests a popup',()=>{
  const links=addressMapLinks('  КПП & склад  ');
  assert.ok(links);
  assert.equal(new URL(links.searchUrl).searchParams.get('text'),'КПП & склад');
  assert.equal(new URL(links.routeUrl).searchParams.get('rtext'),'~КПП & склад');
  assert.equal(new URL(links.routeUrl).searchParams.get('rtt'),'auto');
  assert.equal(addressMapLinks(' '),null);
  assert.deepEqual(externalNavigationProps(true),{});
  assert.deepEqual(externalNavigationProps(false),{target:'_blank',rel:'noopener noreferrer'});
});


test('destination completion is fenced after a new action, point replacement or logout',()=>{
  let session=1;
  const guard=createDestinationActionGuard(()=>session);
  assert.equal(guard.begin()(),false);
  guard.activate();
  const first=guard.begin();assert.equal(first(),true);
  const second=guard.begin();assert.equal(first(),false);assert.equal(second(),true);
  guard.invalidate();assert.equal(second(),false);assert.equal(guard.begin()(),false);
  guard.activate();const replacement=guard.begin();assert.equal(replacement(),true);assert.equal(second(),false);
  session++;assert.equal(replacement(),false);
  guard.invalidate();guard.activate();const next=guard.begin();assert.equal(next(),true);
  guard.invalidate();assert.equal(next(),false);
});


test('invalid API addresses fail closed without breaking the card or guessing a route',()=>{
  for(const raw of [42,{},[],true,'\uD800','КПП\uDC00','\uD800А']) {
    assert.equal(addressMapLinks(raw as string),null);
  }
  const address='КПП 🚚 / склад № 2 & вход';
  const links=addressMapLinks(address);
  assert.ok(links);
  assert.equal(new URL(links.searchUrl).searchParams.get('text'),address);
  assert.equal(new URL(links.routeUrl).searchParams.get('rtext'),'~'+address);
  assert.equal(destinationActions({lat:59,lng:30,address:'\uD800'})?.mapsUrl,'https://yandex.ru/maps/?rtext=~59,30&rtt=auto');
});
