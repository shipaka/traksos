import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Router} from '../src/http/router.ts';
import {composeSosDistantPilot,type DistantPilotOptions} from '../src/http/sosDistantComposition.ts';
import {decodeDistantCompensation} from '../src/services/sosDistantCanonicalQuote.ts';
import type {Db} from '../src/db/index.ts';

const pg={driver:'pg'} as Db;
const options:DistantPilotOptions={isolatedNonproduction:true,schemaReady:true,
  availability:{busyWith:async()=>false,hasUpcomingReservation:async()=>false},
  policy:{enabled:async()=>false,verifyCurrentRoadPlan:async()=>false,
    authorizeIssue:async()=>false,authorizeRevocation:async()=>false}};
test('composition defaults closed and requires explicit isolated schema and policy',()=>{
  assert.equal(composeSosDistantPilot(pg),null);
  assert.equal(composeSosDistantPilot(pg,{...options,isolatedNonproduction:false}),null);
  assert.equal(composeSosDistantPilot(pg,{...options,schemaReady:false}),null);
  assert.equal(composeSosDistantPilot({driver:'mini'} as Db,options),null);
  assert.equal(composeSosDistantPilot(pg,{...options,policy:{} as DistantPilotOptions['policy']}),null);
});
test('isolated registrar exposes only owner/performer consent paths, never public issuer',()=>{
  const previous=process.env.NODE_ENV;
  try{
    process.env.NODE_ENV='production';
    assert.equal(composeSosDistantPilot(pg,options),null);
    process.env.NODE_ENV='test';
    const pilot=composeSosDistantPilot(pg,options);
    assert.ok(pilot);
    const router=new Router();
    pilot.register(router);
    assert.ok(router.match('GET','/api/orders/example/distant-offers'));
    assert.ok(router.match('POST','/api/orders/example/distant-offers/decision'));
    for(const action of ['inbox','preview','confirm','withdraw'])
      assert.ok(router.match('POST','/api/performer/distant-offers/'+action));
    for(const action of ['issue','revoke','assign','pay'])
      assert.equal(router.match('POST','/api/performer/distant-offers/'+action),null);
  }finally{
    if(previous===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previous;
  }
});
test('historical compensation requires conserved exact minor units and both fee caps',()=>{
  const c={grossCallOutKopecks:200000,clientFeeKopecks:10000,customerTotalKopecks:210000,
    performerCommissionKopecks:10000,performerNetCallOutKopecks:190000};
  assert.deepEqual(decodeDistantCompensation(c,210000),c);
  for(const raw of [null,{...c,clientFeeKopecks:1},{...c,performerNetCallOutKopecks:190001},
    {...c,performerCommissionKopecks:-1},{...c,other:0},{...c,grossCallOutKopecks:'200000'}])
    assert.equal(decodeDistantCompensation(raw,210000),null);
  assert.equal(decodeDistantCompensation(c,210001),null);
});
