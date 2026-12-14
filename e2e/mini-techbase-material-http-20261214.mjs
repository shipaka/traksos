// Integration acceptance of merged #1711. Run only on a disposable DB.
import assert from 'node:assert/strict';

assert.equal(process.env.NODE_ENV,'test','test environment required');
assert.equal(process.env.SANDBOX_INSTANCE??'false','false','isolated application, not production sandbox');
const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.ok(['postgres:','postgresql:'].includes(database.protocol),'PostgreSQL URI only');
assert.equal(database.search+database.hash,'','no connection-string overrides');
assert.equal(database.hostname,'127.0.0.1','local DB only');
assert.equal(database.pathname,'/traksos_mini_material_stand','disposable DB only (setup resets public schema)');
assert.equal(process.env.MINI_MATERIAL_STAND_RESET,'YES','explicit disposable schema reset consent');
const flags=['MINI_SUBSCRIPTIONS_ENABLED','MINI_TECHBASE_MATERIAL_PILOT_ENABLED'];
const previous=flags.map(k=>process.env[k]);
process.env.MINI_SUBSCRIPTIONS_ENABLED='true';
delete process.env.MINI_TECHBASE_MATERIAL_PILOT_ENABLED;
const {setup}=await import('../server/test/helpers.ts');
const id='maz-dch8167-1-can-reference',version='r1';
const miniPath='/api/mini/techbase/materials/'+id+'/'+version;
let t;
try{
  t=await setup();
  assert.equal(t.db.driver,'pg','real PostgreSQL required for acceptance');
  const admin=await t.login('+79990000001');
  const master=await t.login('+79995553561','master');
  const client=await t.login('+79995553562','client');
  async function grant(u){
    const grant=await t.api('POST','/api/admin/mini-subscriptions/'+u.id,{expiresAt:Date.now()+86400000},admin.token);
    assert.equal(grant.status,200);
    const key=await t.api('POST','/api/me/mini-subscription/key',{},u.token);
    assert.equal(key.status,200);
    assert.match(key.body.token,/^[0-9a-f]{64}$/);
    return key.body;
  }
  async function mini(token,path=miniPath){
    const response=await fetch(t.base+path,{headers:token?{'X-Mini-Subscription-Key':token}:{}});
    assert.match(response.headers.get('cache-control')??'',/no-store/);
    return {status:response.status,body:await response.json()};
  }
  const masterKey=await grant(master),clientKey=await grant(client);
  const web=await t.api('GET','/api/techbase/materials/'+id+'/'+version+'?audience=master',undefined,master.token);
  assert.equal(web.status,200);
  assert.equal(web.body.id,id);assert.equal(web.body.version,version);
  assert.equal(web.body.illustratedMaterial.status,'approved');
  assert.equal((await mini(masterKey.token)).status,403,'default-off pilot');
  process.env.MINI_TECHBASE_MATERIAL_PILOT_ENABLED='true';
  const first=await mini(masterKey.token);
  assert.equal(first.status,200);
  assert.deepEqual(first.body,{accountId:masterKey.accountId,material:web.body});
  assert.equal((await mini()).status,403);
  assert.equal((await mini('invalid')).status,403);
  assert.equal((await mini(clientKey.token)).status,403);
  assert.equal((await mini(masterKey.token,miniPath.replace('/r1','/r2'))).status,404);
  assert.equal((await mini(masterKey.token,miniPath.replace(id,'other-component'))).status,404);
  const rotated=await t.api('POST','/api/me/mini-subscription/key',{},master.token);
  assert.equal(rotated.status,200);
  assert.equal((await mini(masterKey.token)).status,403,'old key invalid after rotation');
  assert.deepEqual((await mini(rotated.body.token)).body,first.body);
  // Expiry fixture in disposable test DB only. Never change a live subscription.
  await t.db.query('update mini_subscriptions set expires_at=$2 where owner_id=$1',[master.id,new Date(Date.now()-60000)]);
  assert.equal((await mini(rotated.body.token)).status,403,'expired');
  const renewed=await grant(master);
  assert.equal((await mini(renewed.token)).status,200);
  process.env.MINI_TECHBASE_MATERIAL_PILOT_ENABLED='false';
  assert.equal((await mini(renewed.token)).status,403,'disabled even for valid master');
  process.env.MINI_TECHBASE_MATERIAL_PILOT_ENABLED='true';
  assert.equal((await mini(renewed.token)).status,200,'re-enabled with valid master');
  const revoked=await t.api('POST','/api/admin/mini-subscriptions/'+master.id+'/revoke',{},admin.token);
  assert.equal(revoked.status,200);
  assert.equal((await mini(renewed.token)).status,403,'revoked');
  process.env.MINI_TECHBASE_MATERIAL_PILOT_ENABLED='false';
  assert.equal((await mini(clientKey.token)).status,403);
  console.log('PASS exact web/Mini HTTP equality, no-store, default-off, role, key rotation, expiry, revocation and wrong revision/ID');
}finally{
  flags.forEach((k,i)=>{if(previous[i]===undefined)delete process.env[k];else process.env[k]=previous[i];});
  await t?.close();
}
