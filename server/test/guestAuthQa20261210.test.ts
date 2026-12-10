import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeGuestSmsCode,guestCustomerRoleLabel} from '../../web/src/screens/guestAuthQa20261210.ts';
test('SMS normalizes separators before limiting to six digits',()=>{assert.equal(normalizeGuestSmsCode('12 34 56'),'123456');assert.equal(normalizeGuestSmsCode('12-34-56-78'),'123456');assert.equal(normalizeGuestSmsCode(''),'');});
test('client confirmation labels distinguish selected roles',()=>{assert.equal(guestCustomerRoleLabel('driver'),'Водитель автопарка');assert.equal(guestCustomerRoleLabel('owner'),'Владелец / автопарк');});
