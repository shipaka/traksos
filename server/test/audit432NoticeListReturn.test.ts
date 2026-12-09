import test from 'node:test';
import assert from 'node:assert/strict';
import {createListReturnStore} from '../../web/src/listReturn.ts';
import {normalizeAdminLookup,dispatchMatches,formatReferralPoints,foreignReferral,isDispatchSearching} from '../../web/src/audit432AdminReferral.ts';

test('dispatcher distinguishes owner approval from actual search and accepts visible number or service name',()=>{
  assert.equal(isDispatchSearching('awaiting_owner'),false);
  assert.equal(isDispatchSearching('searching'),true);
  assert.equal(dispatchMatches('№ 99101',[99101,'tow','Эвакуатор']),true);
  assert.equal(dispatchMatches('эвакуатор',[99101,'tow','Эвакуатор']),true);
  assert.equal(dispatchMatches('99102',[99101,'tow','Эвакуатор']),false);
  assert.equal(normalizeAdminLookup(' №99101 '),'99101');
  assert.equal(normalizeAdminLookup('ООО №1'),'ООО №1');
});
test('referral display preserves exact kopecks, including fractional expiry',()=>{
  assert.equal(formatReferralPoints(49),'0,49');
  assert.equal(formatReferralPoints(101),'1,01');
  assert.equal(formatReferralPoints(100),'1');
  assert.equal(formatReferralPoints(-49),'-0,49');
  assert.equal(formatReferralPoints(NaN),'—');
  assert.equal(foreignReferral('#/r/other','own'),true);
  assert.equal(foreignReferral('#/r/own','own'),false);
  assert.equal(foreignReferral('#/invite','own'),false);
  assert.equal(foreignReferral('#/r/%E0','own'),true);
});
test('return snapshot only available to original account and role on originating route',()=>{
  const store=createListReturnStore();
  const value={scope:'a:moderator',key:'support-staff',source:'#/moderation',target:'#/support/t',back:'#/moderation/support',row:'support:t',state:{status:'closed',page:2,number:'15'}};
  store.remember(value);store.move(value.target);
  assert.equal(store.peek('b:moderator',value.key,value.back),null);
  assert.equal(store.peek('a:admin',value.key,value.back),null);
  assert.equal(store.peek(value.scope,value.key,value.target),null);
  assert.equal(store.back(value.scope,value.target,'#/support'),value.back);
  store.move(value.back);
  assert.deepEqual(store.peek(value.scope,value.key,value.back),value);
  store.consume(value);
  assert.equal(store.peek(value.scope,value.key,value.back),null);
});
test('unrelated route and auth change discard return memory',()=>{
  const store=createListReturnStore();
  const value={scope:'a:admin',key:'dispatch',source:'#/admin/section/dispatch',target:'#/order/1',back:'#/admin/section/dispatch',row:'dispatch:1',state:{query:'99101',view:'owner'}};
  store.remember(value);store.move('#/profile');
  assert.equal(store.peek(value.scope,value.key,value.back),null);
  store.remember(value);store.clear();
  assert.equal(store.peek(value.scope,value.key,value.back),null);
});
