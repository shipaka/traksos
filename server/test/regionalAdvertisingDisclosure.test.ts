import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Router,type Ctx} from '../src/http/router.ts';
import {registerRegionalAdvertisingReviewRoutes} from '../src/http/regionalAdvertisingReviewRoutes.ts';
import {readRegionalAdvisory,type RegionalAdvisoryProvider} from '../src/services/regionalAdvertisingDisclosure.ts';

const actor='11111111-1111-4111-8111-111111111111';
const now=()=>new Date('2026-12-01T10:00:00.000Z');
function release(){
  return {releaseId:'r1',methodologyId:'m1',policyId:'p1',frozen:true,currency:'RUB',
    scope:{regionId:'spb',service:'diag',from:'2026-11-23T00:00:00.000Z',to:'2026-11-30T00:00:00.000Z'},
    asOf:'2026-12-01T00:00:00.000Z',expiresAt:'2026-12-02T00:00:00.000Z',
    sourceRevisions:{spend:'s1',demand:'d1',supply:'a1',disclosure:'c1'},
    policy:{minOrders:20,minFailed:5,minSlots:10,minSpendKopecks:10000,minFailureBps:2500,minUncoveredBps:3000},
    spend:{confirmedKopecks:10000,unattributedKopecks:0},
    demand:{orders:20,failedNoProvider:5,attributedConversions:10,unknownAttribution:0},
    availability:{observedSlots:15,slotsWithoutEligibleProvider:5},
    cells:{spendSubjects:8,demandSubjects:15,failedSubjects:5,nonFailedSubjects:10,convertedSubjects:8,
      nonConvertedSubjects:7,supplySubjects:6},minimumCell:5};
}
function fixture(){
  const raw=release(),calls:string[]=[];
  let budget=true,approval=true,live=true;
  const authorizations:Parameters<RegionalAdvisoryProvider['authorizeDisclosure']>[0][]=[];
  const provider:RegionalAdvisoryProvider={
    reserveRead:async()=>{calls.push('budget');return budget;},
    readPublished:async()=>{calls.push('read');return raw;},
    authorizeDisclosure:async x=>{calls.push('approve');authorizations.push(x);return approval;},
  };
  return {raw,calls,provider,authorizations,authorize:async()=>live,
    deny:()=>{live=false;},limit:()=>{budget=false;},rejectApproval:()=>{approval=false;}};
}
test('only fixed coarse recommendation is disclosed; private metrics remain internal',async()=>{
  const f=fixture();
  const result=await readRegionalAdvisory(f.provider,actor,f.authorize,now);
  assert.deepEqual(result,{status:'ok',report:{methodology:'regional-advertising-review-v1',releaseId:'r1',
    scope:f.raw.scope,expiresAt:f.raw.expiresAt,recommendation:'review_spend_and_coverage'}});
  assert.deepEqual(f.calls,['budget','read','approve']);
  assert.match(f.authorizations[0].artifactDigest,/^[a-f0-9]{64}$/);
  assert.match(f.authorizations[0].outputDigest,/^[a-f0-9]{64}$/);
});
test('exact private source revision and metrics bind approval even if recommendation unchanged',async()=>{
  const f=fixture();
  await readRegionalAdvisory(f.provider,actor,f.authorize,now);
  f.raw.sourceRevisions.spend='s2';f.raw.spend.confirmedKopecks++;
  await readRegionalAdvisory(f.provider,actor,f.authorize,now);
  assert.notEqual(f.authorizations[0].artifactDigest,f.authorizations[1].artifactDigest);
  assert.equal(f.authorizations[0].outputDigest,f.authorizations[1].outputDigest);
});
test('small cells, unknown attribution, missing or expired release withhold uniformly',async()=>{
  for(const mutate of [(r:ReturnType<typeof release>)=>{r.cells.failedSubjects=4;},
    (r:ReturnType<typeof release>)=>{r.demand.unknownAttribution=1;},
    (r:ReturnType<typeof release>)=>{r.expiresAt='2026-12-01T09:00:00.000Z';},
    (r:ReturnType<typeof release>)=>{r.cells.demandSubjects=21;}]){
    const f=fixture();mutate(f.raw);
    assert.deepEqual(await readRegionalAdvisory(f.provider,actor,f.authorize,now),{status:'unavailable'});
    assert.ok(!f.calls.includes('approve'));
  }
  const f=fixture();
  assert.deepEqual(await readRegionalAdvisory({...f.provider,readPublished:async()=>null},actor,f.authorize,now),{status:'unavailable'});
});
test('authorization and budget gates precede private read',async()=>{
  const f=fixture();f.deny();
  assert.deepEqual(await readRegionalAdvisory(f.provider,actor,f.authorize,now),{status:'denied'});
  assert.deepEqual(f.calls,[]);
  const g=fixture();g.limit();
  assert.deepEqual(await readRegionalAdvisory(g.provider,actor,g.authorize,now),{status:'limited'});
  assert.deepEqual(g.calls,['budget']);
});
test('independent approval rejection and late revocation cannot return data',async()=>{
  const f=fixture();f.rejectApproval();
  assert.deepEqual(await readRegionalAdvisory(f.provider,actor,f.authorize,now),{status:'unavailable'});
  const g=fixture();
  const provider={...g.provider,authorizeDisclosure:async()=>{g.deny();return true;}};
  assert.deepEqual(await readRegionalAdvisory(provider,actor,g.authorize,now),{status:'denied'});
});
test('late expiry suppresses release after approval',async()=>{
  const f=fixture();let t=now();
  const p={...f.provider,authorizeDisclosure:async()=>{t=new Date('2026-12-03T00:00:00.000Z');return true;}};
  assert.deepEqual(await readRegionalAdvisory(p,actor,f.authorize,()=>t),{status:'unavailable'});
});
test('optional GET route rejects filters and non-admin before source reads',async()=>{
  const r=new Router(),path='/api/admin/regional-demand/advertising-review',f=fixture();
  registerRegionalAdvertisingReviewRoutes(r);
  assert.equal(r.match('GET',path),null);
  registerRegionalAdvertisingReviewRoutes(r,{enabled:true,provider:f.provider,authorize:f.authorize,now});
  const route=r.match('GET',path);
  assert.ok(route);
  const c={user:{id:actor,roles:['admin'],status:'active',owner_id:null},query:new URLSearchParams('region=lo')} as unknown as Ctx;
  await assert.rejects(async()=>route.route.handler(c));
  c.query=new URLSearchParams();c.user={...c.user!,roles:['client']};
  await assert.rejects(async()=>route.route.handler(c));
  assert.deepEqual(f.calls,[]);
  assert.equal(r.match('POST',path),null);
});
