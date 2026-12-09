import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guestExplorePath, guestSearchScore, guestCustomerDestination } from '../../web/src/guestCatalog.ts';

test('PUB47 query words match across fields without accepting unrelated words',()=>{
 const title='Эвакуатор',hint='Перевозка грузового автомобиля',tags='эвакуация тягач грузовик';
 assert.ok(guestSearchScore('эвакуация тягач',title,hint,tags)>0);
 assert.ok(guestSearchScore('эвакуация   тягач',title,hint,tags)>0);
 assert.equal(guestSearchScore('эвакуация страхование',title,hint,tags),0);
 assert.equal(guestSearchScore('!!!',title,hint,tags),0);
 assert.ok(guestSearchScore('эвакуатор',title,hint,tags)>guestSearchScore('тягач эвакуация',title,hint,tags));
});
test('PUB47 guest results preserve approved service context, not login permissions',()=>{
 assert.equal(guestExplorePath('insurance'),'/explore/insurance');
 assert.equal(guestExplorePath('van'),'/explore/van');
 assert.equal(guestExplorePath('tow'),'/explore/tow');
 assert.equal(guestCustomerDestination('van'),'#/sos/master');
 assert.equal(guestCustomerDestination('invalid'),null);
});
