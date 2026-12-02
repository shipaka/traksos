import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import {AnalyticsIngestion,type ObservationContext} from '../src/services/analyticsIngestion.ts';

const ctx:ObservationContext={measurementAllowed:true,excludedTraffic:false,surface:'public_home',platform:'desktop_web',allowedServices:new Set(['electric'])};
const batch=(sessionId:string)=>({sessionId,events:[{eventId:randomUUID(),chainId:randomUUID(),serviceId:'electric',kind:'click'}]});
test('public intake needs a server grant and revocation prevents reuse across instances',async()=>{
  const t=await setup();
  try{
    const a=new AnalyticsIngestion(t.db,Buffer.alloc(32,8));
    const b=new AnalyticsIngestion(t.db,Buffer.alloc(32,8));
    assert.equal((await a.recordConsented(batch(randomUUID()),ctx)).status,'excluded');
    const grant=await a.issueConsent();
    assert.ok(grant);
    assert.ok(Date.parse(grant.expiresAt)>Date.now());
    assert.equal((await b.recordConsented(batch(grant.sessionId),{...ctx,measurementAllowed:false})).status,'excluded');
    const input=batch(grant.sessionId);
    assert.equal((await b.recordConsented(input,ctx)).inserted,1);
    assert.equal((await a.recordConsented(input,ctx)).inserted,0);
    const grants=await t.db.query('select * from analytics_consent_grants');
    assert.equal(grants.length,1);
    assert.ok(!JSON.stringify(grants).includes(grant.sessionId));
    // Race an incoming event against revocation: either the event is excluded
    // or the revocation transaction deletes it before returning.
    await Promise.all([b.recordConsented(batch(grant.sessionId),ctx),a.eraseSession(grant.sessionId)]);
    assert.equal((await b.recordConsented(batch(grant.sessionId),ctx)).status,'excluded');
    assert.equal((await t.db.query('select * from analytics_observations')).length,0);
    assert.ok((await t.db.one('select revoked_at from analytics_consent_grants'))?.revoked_at);
    await a.eraseSession(grant.sessionId);
  }finally{await t.close();}
});
test('expired grants are rejected and consent issuance is bounded across instances',async()=>{
  const t=await setup();
  try{
    const a=new AnalyticsIngestion(t.db,Buffer.alloc(32,9));
    const b=new AnalyticsIngestion(t.db,Buffer.alloc(32,9));
    const grant=await a.issueConsent();
    assert.ok(grant);
    await t.db.query("update analytics_consent_grants set issued_at=now()-interval '31 minutes',expires_at=now()-interval '1 minute'");
    assert.equal((await b.recordConsented(batch(grant.sessionId),ctx)).status,'excluded');
    // Fill the quota with disposable grants, then race the last remaining slot.
    await t.db.query("insert into analytics_consent_grants(session_key,expires_at) select lpad(to_hex(n),64,'0'),now()+interval '30 minutes' from generate_series(1,99) n");
    const results=await Promise.all([a.issueConsent(),b.issueConsent()]);
    assert.equal(results.filter(Boolean).length,1);
    assert.equal(await a.issueConsent(),null);
  }finally{await t.close();}
});
