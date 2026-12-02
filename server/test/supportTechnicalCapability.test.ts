import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('technical capability defaults off and is private',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996675601');
    assert.deepEqual(ok(await t.api('GET','/api/support/technical-capability',undefined,a.token)),{enabled:false});
    assert.equal((await t.api('GET','/api/support/technical-capability')).status,401);
  }finally{await t.close();}
});
test('enabled technical capability reflects live user eligibility',{timeout:60000},async()=>{
  const t=await setup({supportDiagnosticsEnabled:true});
  try{
    const a=await t.login('+79996675602');
    const path='/api/support/technical-capability';
    assert.deepEqual(ok(await t.api('GET',path,undefined,a.token)),{enabled:true});
    assert.equal((await t.api('GET',path+'?extra=1',undefined,a.token)).status,400);
    await t.db.query('update users set delete_requested_at=now() where id=$1',[a.id]);
    const disabled=await t.api('GET',path,undefined,a.token);
    assert.ok(disabled.status===403 || (disabled.status===200 && disabled.body.enabled===false));
  }finally{await t.close();}
});
