import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import {AnalyticsIngestion, type ObservationContext} from '../src/services/analyticsIngestion.ts';

const ctx:ObservationContext={measurementAllowed:true,excludedTraffic:false,surface:'public_home',platform:'desktop_web',allowedServices:new Set(['electric','tow'])};
const batch=(sessionId=randomUUID(),count=1)=>({
  sessionId,
  events:Array.from({length:count},()=>({eventId:randomUUID(),chainId:randomUUID(),serviceId:'electric',kind:'click'})),
});
test('strict intake rejects extra or forged fields, unknown services, and opt-out before persistence',async()=>{
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg');
    const service=new AnalyticsIngestion(t.db,Buffer.alloc(32,1));
    const b=batch();
    assert.equal((await service.record(b,{...ctx,measurementAllowed:false})).status,'excluded');
    assert.equal((await service.record(b,{...ctx,excludedTraffic:true})).status,'excluded');
    assert.equal((await service.record({...b,phone:'test'},ctx)).status,'invalid');
    assert.equal((await service.record({...b,events:[{...b.events[0],kind:'completed'}]},ctx)).status,'invalid');
    assert.equal((await service.record({...b,events:[{...b.events[0],verified:true}]},ctx)).status,'invalid');
    assert.equal((await service.record({...b,events:[{...b.events[0],serviceId:'not_allowed'}]},ctx)).status,'invalid');
    assert.equal((await service.record({...b,events:[b.events[0],b.events[0]]},ctx)).status,'invalid');
    assert.equal((await service.record(batch(randomUUID(),21),ctx)).status,'invalid');
    assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from analytics_observations'))?.n,0);
  }finally{await t.close();}
});
test('PostgreSQL deduplication survives concurrent writes; session cleanup and retention work',async()=>{
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg');
    const secret=Buffer.alloc(32,2);
    const a=new AnalyticsIngestion(t.db,secret);
    const b=new AnalyticsIngestion(t.db,secret);
    const input=batch();
    const results=await Promise.all([a.record(input,ctx),b.record(input,ctx)]);
    assert.equal(results.reduce((sum,r)=>sum+r.inserted,0),1);
    const rows=await t.db.query('select * from analytics_observations');
    assert.equal(rows.length,1);
    for(const id of [input.sessionId,input.events[0].eventId,input.events[0].chainId])
      assert.ok(!JSON.stringify(rows).includes(id));
    assert.match(rows[0].event_key,/^[0-9a-f]{64}$/);
    assert.ok(rows[0].received_at);
    const other=batch();
    assert.equal((await a.record(other,ctx)).inserted,1);
    await a.eraseSession(input.sessionId);
    assert.equal((await t.db.query('select * from analytics_observations')).length,1);
    await t.db.query("update analytics_observations set received_at=now()-interval '91 days'");
    await a.purgeExpired();
    assert.equal((await t.db.query('select * from analytics_observations')).length,0);
  }finally{await t.close();}
});
test('rolling quota is shared by concurrent service instances',async()=>{
  const t=await setup();
  try{
    const a=new AnalyticsIngestion(t.db,Buffer.alloc(32,3));
    const session=randomUUID();
    for(let i=0;i<5;i++) assert.equal((await a.record(batch(session,20),ctx)).inserted,20);
    const b=new AnalyticsIngestion(t.db,Buffer.alloc(32,3));
    const outcomes=await Promise.all([a.record(batch(session,20),ctx),b.record(batch(session,20),ctx)]);
    assert.deepEqual(outcomes.map(x=>x.status).sort(),['limited','stored']);
    assert.equal(outcomes.reduce((n,x)=>n+x.inserted,0),20);
    assert.equal((await a.record(batch(session),ctx)).status,'limited');
    assert.equal((await a.record(batch(),ctx)).inserted,1);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from analytics_observations'))?.n,121);
  }finally{await t.close();}
});
