import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import {DEMO,seed} from '../src/seed.ts';
import {AnalyticsIngestion,type ObservationContext} from '../src/services/analyticsIngestion.ts';

const ctx:ObservationContext={measurementAllowed:true,excludedTraffic:false,surface:'public_home',platform:'desktop_web',allowedServices:new Set(['electric','tow'])};
const endpoint='/api/admin/analytics/weekly';
test('weekly analytics route enforces real server auth and suppresses small groups',async()=>{
  const t=await setup();
  const {config}=await import('../src/config.ts');
  const previousModerators=[...config.moderatorPhones];
  try{
    config.moderatorPhones.splice(0,config.moderatorPhones.length,DEMO.moderator);
    await seed(t.db);
    const admin=await t.login('+79990000001');
    const moderator=await t.login(DEMO.moderator);
    const client=await t.login(DEMO.client);
    const path=endpoint+'?week=2026-11-23';
    assert.equal((await t.api('GET',path)).status,401);
    assert.equal((await t.api('GET',path,undefined,moderator.token)).status,403);
    assert.equal((await t.api('GET',path,undefined,client.token)).status,403);
    const empty=await t.api('GET',path,undefined,admin.token);
    assert.equal(empty.status,200);
    assert.equal(empty.body.status,'no_visible_groups');
    assert.deepEqual(empty.body.rows,[]);
    const intake=new AnalyticsIngestion(t.db,Buffer.alloc(32,7));
    for(let i=0;i<5;i++){
      const sessionId=randomUUID(),chainId=randomUUID();
      const events=[{eventId:randomUUID(),chainId,serviceId:'electric',kind:'view'}];
      if(i<4) events.push({eventId:randomUUID(),chainId,serviceId:'tow',kind:'click'});
      if(i===0) events.push({eventId:randomUUID(),chainId,serviceId:'electric',kind:'call_attempt'});
      assert.equal((await intake.record({sessionId,events},ctx)).status,'stored');
    }
    await t.db.query("update analytics_observations set received_at='2026-11-24T12:00:00Z'");
    const result=await t.api('GET',path,undefined,admin.token);
    assert.equal(result.status,200);
    assert.equal(result.body.status,'visible_groups');
    assert.equal(result.body.businessOutcomesMeasured,false);
    assert.deepEqual(result.body.rows.map((r:any)=>r.serviceId),['electric']);
    const bands=result.body.rows[0].bands;
    assert.equal(bands.sessions,'5-9');
    assert.equal(bands.calls,null);
    assert.equal(bands.views,'5-9');
    assert.ok(!('hasObservations' in result.body));
    assert.ok(!('hiddenCount' in result.body));
    for(const invalid of [
      '', '?week=2026-11-24','?week=2026-11-30','?week=2026-11-23&platform=android',
      '?week=2026-11-23&week=2026-11-16','?week=2026-02-30','?week=2026-01-05',
    ]) assert.equal((await t.api('GET',endpoint+invalid,undefined,admin.token)).status,400,invalid);
  }finally{
    config.moderatorPhones.splice(0,config.moderatorPhones.length,...previousModerators);
    await t.close();
  }
});
