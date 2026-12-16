import test from 'node:test';
import assert from 'node:assert/strict';

// setup() resets public. Accept only the explicit loopback service published by
// the disposable PostgreSQL server shard; no fallback or connection overrides.
const shardUrl='postgres://postgres@127.0.0.1:5432/traksos_test';
const flags=['NODE_ENV','MINI_SUBSCRIPTIONS_ENABLED','MINI_TECHBASE_MATERIAL_PILOT_ENABLED','MINI_TECHBASE_SHARED_ENABLED'] as const;
const cardId='maz-dch8167-1-can-reference',version='r1';
const miniPath='/api/mini/techbase/materials/'+cardId+'/'+version;
type Key={token:string;accountId:string};
const inRequiredShard=process.env.GITHUB_ACTIONS==='true';
const explicitlyDisposable=process.env.MINI_MATERIAL_STAND_RESET==='YES';

function keyFrom(value:unknown):Key{
  assert.ok(value&&typeof value==='object'&&'token' in value&&'accountId' in value&&
    typeof value.token==='string'&&/^[0-9a-f]{64}$/.test(value.token)&&
    typeof value.accountId==='string'&&/^[0-9a-f-]{36}$/.test(value.accountId),'Expected a fixture key and account identifier');
  return {token:value.token,accountId:value.accountId};
}

test('disposable PostgreSQL: Web and Mini share the exact approved card through the real key lifecycle',{
  skip:!inRequiredShard&&!explicitlyDisposable?'Requires the GitHub disposable shard or an explicit local schema reset opt-in':false,
},async()=>{
  assert.ok(inRequiredShard||explicitlyDisposable,'Explicit disposable schema reset required');
  assert.ok(process.env.TEST_DATABASE_URL===shardUrl,'Use only the explicit disposable server-shard PostgreSQL database');
  assert.ok(process.env.NODE_ENV===undefined||process.env.NODE_ENV==='test','Test environment only');
  assert.ok(process.env.SANDBOX_INSTANCE===undefined||process.env.SANDBOX_INSTANCE==='false','Isolated application only');
  assert.ok(!process.env.PGOPTIONS&&!process.env.PGHOSTADDR&&!process.env.PGSERVICE&&!process.env.PGSERVICEFILE,
    'No PostgreSQL connection overrides');
  const before=flags.map(k=>process.env[k]);
  process.env.NODE_ENV='test';
  process.env.MINI_SUBSCRIPTIONS_ENABLED='true';
  delete process.env.MINI_TECHBASE_MATERIAL_PILOT_ENABLED;
  delete process.env.MINI_TECHBASE_SHARED_ENABLED; // approved legacy pilot card only
  let t:import('./helpers.ts').T|undefined;
  try{
    const {setup}=await import('./helpers.ts');
    const app=t=await setup();
    assert.equal(app.db.driver,'pg');
    const admin=await app.login('+79990000001');
    const master=await app.login('+79995553561','master');
    const client=await app.login('+79995553562','client');
    const keyPath='/api/me/mini-subscription/key';
    const grantPath=(id:string)=>'/api/admin/mini-subscriptions/'+id;
    const grantBody=()=>({expiresAt:Date.now()+86400000});
    async function readJson(path:string,headers:Record<string,string>={},method='GET',body?:unknown){
      const response=await fetch(app.base+path,{method,headers:{'content-type':'application/json',...headers},
        ...(body===undefined?{}:{body:JSON.stringify(body)})});
      assert.match(response.headers.get('cache-control')??'',/(?:^|,\s*)no-store(?:\s*,|$)/);
      return {status:response.status,body:await response.json() as unknown};
    }
    function mini(key?:string,path=miniPath){
      return readJson(path,key?{'X-Mini-Subscription-Key':key}:{});
    }
    async function issue(token:string){
      const result=await readJson(keyPath,{Authorization:'Bearer '+token},'POST',{});
      assert.equal(result.status,200);
      return keyFrom(result.body);
    }
    async function grant(u:{id:string;token:string}){
      const result=await readJson(grantPath(u.id),{Authorization:'Bearer '+admin.token},'POST',grantBody());
      assert.equal(result.status,200);
      return issue(u.token);
    }
    assert.equal((await readJson(grantPath(master.id),{Authorization:'Bearer '+client.token},'POST',grantBody())).status,403);
    assert.equal((await readJson(keyPath,{Authorization:'Bearer '+master.token},'POST',{})).status,403);
    const masterKey=await grant(master),clientKey=await grant(client);
    const web=await readJson('/api/techbase/materials/'+cardId+'/'+version+'?audience=master',{Authorization:'Bearer '+master.token});
    assert.equal(web.status,200);
    assert.ok(web.body&&typeof web.body==='object'&&'id' in web.body&&'version' in web.body&&'illustratedMaterial' in web.body);
    assert.equal(web.body.id,cardId);assert.equal(web.body.version,version);
    const figure=web.body.illustratedMaterial;
    assert.ok(figure&&typeof figure==='object'&&'status' in figure&&figure.status==='approved');
    const expected={accountId:masterKey.accountId,material:web.body};
    assert.equal((await mini(masterKey.token)).status,403,'pilot default off');
    process.env.MINI_TECHBASE_MATERIAL_PILOT_ENABLED='true';
    assert.deepEqual(await mini(masterKey.token),{status:200,body:expected});
    assert.equal((await mini()).status,403);
    assert.equal((await mini('invalid')).status,403);
    assert.equal((await mini(clientKey.token)).status,403,'subscription alone does not grant master access');
    assert.equal((await mini(masterKey.token,miniPath.replace('/r1','/r2'))).status,404);
    assert.equal((await mini(masterKey.token,miniPath.replace(cardId,'other-component'))).status,404);
    const rotated=await issue(master.token);
    assert.ok(rotated.token!==masterKey.token,'rotation changes the fixture credential');
    assert.equal((await mini(masterKey.token)).status,403);
    assert.deepEqual(await mini(rotated.token),{status:200,body:expected});
    // Only the disposable fixture is aged; service uses wall-clock expiry.
    await app.db.query('update mini_subscriptions set expires_at=$2 where owner_id=$1',[master.id,new Date(Date.now()-60000)]);
    assert.equal((await mini(rotated.token)).status,403);
    assert.equal((await readJson(keyPath,{Authorization:'Bearer '+master.token},'POST',{})).status,403);
    const renewed=await grant(master);
    assert.deepEqual(await mini(renewed.token),{status:200,body:expected});
    process.env.MINI_TECHBASE_MATERIAL_PILOT_ENABLED='false';
    assert.equal((await mini(renewed.token)).status,403,'authorized master denied immediately after disabling the pilot');
    process.env.MINI_TECHBASE_MATERIAL_PILOT_ENABLED='true';
    assert.deepEqual(await mini(renewed.token),{status:200,body:expected},'same valid key still reads after re-enabling');
    const revoke=await readJson(grantPath(master.id)+'/revoke',{Authorization:'Bearer '+admin.token},'POST',{});
    assert.equal(revoke.status,200);
    assert.equal((await mini(renewed.token)).status,403);
    assert.equal((await readJson(keyPath,{Authorization:'Bearer '+master.token},'POST',{})).status,403);
  }finally{
    try{await t?.close();}
    finally{flags.forEach((k,i)=>{if(before[i]===undefined)delete process.env[k];else process.env[k]=before[i];});}
  }
});
