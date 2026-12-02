import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import {publicAnalyticsOptions,registerAnalyticsPublic} from '../src/http/analyticsPublic.ts';

const origin='https://analytics.example.test';
const secret=Buffer.alloc(32,17);
const options={enabled:true,secret,origin,policyRevision:'preview-v1'};
const prefix='/api/public/analytics/';
test('analytics is disabled by default and refuses sandbox or incomplete configuration',()=>{
  assert.equal(publicAnalyticsOptions({},origin,false),null);
  const env={TRAKSOS_ANALYTICS_SECRET_HEX:secret.toString('hex'),TRAKSOS_ANALYTICS_POLICY_REVISION:'preview-v1'};
  assert.equal(publicAnalyticsOptions(env,origin,false)?.enabled,false);
  assert.equal(publicAnalyticsOptions({...env,TRAKSOS_ANALYTICS_ENABLED:'true'},origin,false)?.enabled,true);
  assert.equal(publicAnalyticsOptions(env,origin,true),null);
  assert.equal(publicAnalyticsOptions(env,'http://example.test',false),null);
});
test('guest consent and event HTTP routes reject forged, cross-origin and unconsented observations',async()=>{
  const t=await setup();
  try{
    const post=async(path:string,body:unknown,headers:Record<string,string>={})=>{
      const response=await fetch(t.base+prefix+path,{method:'POST',headers:{
        'content-type':'application/json',origin,'user-agent':'Mozilla/5.0 Desktop',...headers,
      },body:JSON.stringify(body)});
      return {status:response.status,body:await response.json()};
    };
    const consent={consent:true,policyRevision:options.policyRevision};
    assert.equal((await post('consent',consent)).status,404);
    registerAnalyticsPublic(t.app.router,t.db,options);
    assert.equal((await post('consent',consent,{origin:'https://other.example'})).status,403);
    assert.equal((await post('consent',consent,{'sec-gpc':'1'})).status,403);
    assert.equal((await post('consent',consent,{'user-agent':'ExampleBot'})).status,403);
    assert.equal((await post('consent',{consent:false,policyRevision:options.policyRevision})).status,400);
    assert.equal((await post('consent',{...consent,policyRevision:'old'})).status,400);
    const grant=await post('consent',consent);
    assert.equal(grant.status,200);
    const batch={sessionId:grant.body.sessionId,events:[{eventId:randomUUID(),chainId:randomUUID(),serviceId:'electric',kind:'click'}]};
    assert.equal((await post('events',{...batch,sessionId:randomUUID()})).status,403);
    assert.equal((await post('events',{...batch,phone:'not permitted'})).status,400);
    assert.equal((await post('events',{...batch,events:[{...batch.events[0],kind:'completed'}]})).status,400);
    assert.equal((await post('events',batch,{authorization:'Bearer fake'})).status,403);
    assert.equal((await post('events',{...batch,padding:'x'.repeat(17000)})).status,413);
    assert.equal((await post('events',batch)).body.inserted,1);
    assert.equal((await post('events',batch)).body.inserted,0);
    assert.equal((await t.db.query('select * from analytics_observations')).length,1);
    assert.equal((await post('revoke',{sessionId:grant.body.sessionId},{'sec-gpc':'1'})).status,200);
    assert.equal((await post('events',batch)).status,403);
    assert.equal((await t.db.query('select * from analytics_observations')).length,0);
  }finally{await t.close();}
});
