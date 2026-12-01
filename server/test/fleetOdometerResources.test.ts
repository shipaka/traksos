import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import sharp from 'sharp';
import {setup} from './helpers.ts';
import {createFleetOdometerBudget,pruneFleetOdometerBudget,STAGED_ODOMETER_BUDGET} from '../src/services/fleetOdometerRequestBudget.ts';
import {validateFleetOdometerPhoto} from '../src/services/fleetOdometerPhotoValidator.ts';
import {stagedFleetOdometerOptions} from '../src/services/fleetOdometerComposition.ts';
import type {AuthUser} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';

const actor=(id:string):AuthUser=>({id,name:null,phone:'',roles:['client'],status:'active',owner_id:null});
const tinyPolicy=Object.fromEntries(Object.keys(STAGED_ODOMETER_BUDGET).map(k=>[k,{actor:2,global:3}])) as typeof STAGED_ODOMETER_BUDGET;
const image=()=>sharp(randomBytes(128*128*3),{raw:{width:128,height:128,channels:3}}).jpeg().toBuffer();
test('actual pixel decode accepts generated JPEG and rejects malformed or mislabeled input',async()=>{
  const body=await image();
  await validateFleetOdometerPhoto('image/jpeg',body);
  await assert.rejects(validateFleetOdometerPhoto('image/png',body),{status:400});
  const damaged=Buffer.concat([body.subarray(0,1200),Buffer.from([255,217])]);
  await assert.rejects(validateFleetOdometerPhoto('image/jpeg',damaged),{status:400});
});
test('dimension and embedded EXIF policy reject otherwise valid images',async()=>{
  const large=await sharp({create:{width:4097,height:10,channels:3,background:'#444'}}).jpeg().toBuffer();
  const padded=await sharp(randomBytes(128*128*3),{raw:{width:128,height:128,channels:3}}).withMetadata().jpeg().toBuffer();
  await assert.rejects(validateFleetOdometerPhoto('image/jpeg',large),{status:400});
  await assert.rejects(validateFleetOdometerPhoto('image/jpeg',padded),{status:400});
});
test('composition defaults off and rejects invalid PG budget policy',()=>{
  assert.deepEqual(stagedFleetOdometerOptions({driver:'mini'} as Db,tinyPolicy,false),{enabled:false});
  assert.throws(()=>createFleetOdometerBudget({driver:'mini'} as Db,tinyPolicy));
  assert.throws(()=>createFleetOdometerBudget({driver:'pg'} as Db,{...tinyPolicy,submit:{actor:0,global:3}}));
});
test('PG shared budget enforces atomic actor/global ceilings and rolls back denied reservations',{timeout:90000},async()=>{
  const t=await setup();
  try{
    const a=actor('00000000-0000-4000-8000-000000000001'),b=actor('00000000-0000-4000-8000-000000000002');
    const first=createFleetOdometerBudget(t.db,tinyPolicy),second=createFleetOdometerBudget(t.db,tinyPolicy);
    const results=await Promise.allSettled([first(a,'submit'),second(a,'submit'),first(a,'submit')]);
    assert.equal(results.filter(x=>x.status==='fulfilled').length,2);
    await second(b,'submit');
    await assert.rejects(first(b,'submit'),{status:429});
    const counts=await t.db.query<{scope:string;used:number}>("select scope,used from fleet_odometer_request_budget where operation='submit'");
    assert.equal(counts.find(x=>x.scope==='global')?.used,3);
    await first(a,'list'); // independent operation
    await t.db.query("update fleet_odometer_request_budget set window_start=clock_timestamp()-interval '3 days'");
    assert.equal(await pruneFleetOdometerBudget(t.db,100),3);
    await first(a,'submit');
  }finally{await t.close();}
});
