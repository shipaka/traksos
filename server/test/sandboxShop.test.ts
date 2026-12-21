import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setup } from './helpers.ts';
import { prepareSandboxShop } from '../src/services/sandboxShop.ts';

test('sandbox shop starts open, preserves other settings and respects a later closure', async()=>{
  const t=await setup();
  const env={NODE_ENV:'production', SANDBOX_INSTANCE:'true', TRAKSOS_SANDBOX_SHOP:'true',
    TRAKSOS_SANDBOX_MOCK_CHECKOUT:'true', PAYMENT_PROVIDER:'mock', SMS_PROVIDER:'log', PUSH_PROVIDER:'log'};
  try {
    const read=async()=> (await t.db.one<{value:unknown}>("select value from settings where key='shop'"))?.value;
    await prepareSandboxShop(t.db,{...env,SANDBOX_INSTANCE:'false'});
    assert.equal(await read(),undefined);
    await prepareSandboxShop(t.db,env);
    assert.deepEqual(await read(),{enabled:true});
    await t.db.query(`update settings set value='{"note":"sample"}' where key='shop'`);
    await Promise.all([prepareSandboxShop(t.db,env),prepareSandboxShop(t.db,env)]);
    assert.deepEqual(await read(),{enabled:true,note:'sample'});
    await t.app.settings.set('shop',{enabled:false},null);
    await prepareSandboxShop(t.db,env);
    assert.deepEqual(await read(),{enabled:false,note:'sample'});
  } finally {await t.close();}
});
