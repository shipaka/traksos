import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {Router,forbidden} from '../src/http/router.ts';
import {registerFleetOdometerRoutes,isFleetOdometerUpload,FLEET_ODOMETER_UPLOAD_LIMIT} from '../src/http/fleetOdometerRoutes.ts';
import type {Db} from '../src/db/index.ts';
import {randomUUID} from 'node:crypto';

// Synthetic bytes exercise service encryption and the injected validator call.
// They are deliberately NOT evidence of a complete image decoder.
const sample=(n:number)=>{
  const b=Buffer.alloc(1200,n);b[0]=255;b[1]=216;b[2]=255;return b;
};
const photo=(n:number)=>'data:image/jpeg;base64,'+sample(n).toString('base64');
test('odometer registration fails closed without all dependencies',()=>{
  const db={driver:'pg'} as Db,r=new Router();
  assert.equal(registerFleetOdometerRoutes(r,db),false);
  assert.equal(registerFleetOdometerRoutes(r,db,{enabled:true}),false);
  assert.equal(registerFleetOdometerRoutes(r,db,{enabled:true,budget:async()=>{}}),false);
  assert.equal(registerFleetOdometerRoutes(r,{driver:'mini'} as Db,{enabled:true,budget:async()=>{},validatePhoto:async()=>{}}),false);
  assert.equal(r.match('POST','/api/vehicles/id/odometer'),null);
  assert.equal(isFleetOdometerUpload('POST','/api/vehicles/id/odometer/'),true);
  assert.equal(isFleetOdometerUpload('GET','/api/vehicles/id/odometer'),false);
  assert.equal(isFleetOdometerUpload('POST','/api/vehicles/id/odometer/id/review'),false);
  assert.equal(FLEET_ODOMETER_UPLOAD_LIMIT,2000000);
});

test('PG HTTP odometer lifecycle: role scope, idempotency, private photo, transfer invalidation',{timeout:90000},async()=>{
  let validations=0,denyBudget=false;
  const t=await setup({fleetOdometer:{enabled:true,
    budget:async()=>{if(denyBudget)throw forbidden();},
    validatePhoto:async(mime,b)=>{validations++;assert.equal(mime,'image/jpeg');assert.equal(b.length,1200);}
  }});
  try{
    const owner=await t.login('+79996541231'),other=await t.login('+79996541232'),driver=await t.login('+79996541233');
    const v=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},owner.token)).id;
    const path='/api/vehicles/'+v+'/odometer';
    // Establish a current legacy driver assignment in the isolated PG fixture.
    await t.db.query("update users set roles='{driver}',owner_id=$2 where id=$1",[driver.id,owner.id]);
    await t.db.query("update vehicles set driver_id=$2,driver_since=clock_timestamp() where id=$1",[v,driver.id]);
    const now=await t.db.one<{at:string}>("select to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as at");
    const observedAt=new Date(Date.parse(now!.at)+10).toISOString();
    await new Promise(resolve=>setTimeout(resolve,30));
    const input={requestKey:randomUUID(),observedAt,value:1000,unit:'km',photo:photo(4)};
    assert.equal((await t.api('POST',path,input)).status,401);
    assert.deepEqual(ok(await t.api('GET',path+'/capability',undefined,owner.token)),{submit:true,review:true});
    assert.deepEqual(ok(await t.api('GET',path+'/capability',undefined,other.token)),{submit:false,review:false});
    // Login again after assigning the driver role, so current auth is used.
    assert.deepEqual(ok(await t.api('GET',path+'/capability',undefined,driver.token)),{submit:true,review:false});
    assert.equal((await t.api('GET',path,undefined,driver.token)).status,403);
    assert.equal((await t.api('POST',path,{...input,vehicleId:v},driver.token)).status,400);
    denyBudget=true;assert.equal((await t.api('POST',path,input,driver.token)).status,403);denyBudget=false;
    assert.equal(validations,0);
    const submitted=ok(await t.api('POST',path,input,driver.token));
    assert.equal(submitted.replayed,false);
    const eid=submitted.id,reviewPath=path+'/'+eid+'/review',filePath=path+'/'+eid+'/photo';
    const retry=ok(await t.api('POST',path,input,driver.token));
    assert.equal(retry.id,eid);assert.equal(retry.replayed,true);
    assert.equal((await t.api('POST',path,{...input,value:1001},driver.token)).status,409);
    assert.equal((await t.api('POST',path,{...input,requestKey:randomUUID()},driver.token)).status,409);
    const rows=ok(await t.api('GET',path,undefined,owner.token));
    assert.equal(rows[0].status,'pending');assert.equal(rows[0].confirmed_km,null);
    assert.ok(!JSON.stringify(rows).includes('ciphertext'));
    assert.equal((await t.api('GET',path+'?limit=1&limit=2',undefined,owner.token)).status,400);
    const file=await fetch(t.base+filePath,{headers:{authorization:'Bearer '+owner.token}});
    assert.equal(file.status,200);assert.equal(file.headers.get('cache-control'),'private, no-store');
    assert.deepEqual(Buffer.from(await file.arrayBuffer()),sample(4));
    const review={action:'confirm',value:1000,unit:'km',continuity:'baseline',note:'Проверено по фото'};
    assert.equal((await t.api('POST',reviewPath,review,driver.token)).status,403);
    assert.equal((await t.api('GET',filePath,undefined,other.token)).status,403);
    assert.equal(ok(await t.api('POST',reviewPath,review,owner.token)).status,'confirmed');
    assert.equal(ok(await t.api('POST',reviewPath,review,owner.token)).replayed,true);
    assert.equal((await t.api('POST',reviewPath,{...review,value:2000},owner.token)).status,409);
    await t.db.query('update vehicles set owner_id=$2,driver_id=null,driver_since=null where id=$1',[v,other.id]);
    assert.deepEqual(ok(await t.api('GET',path,undefined,other.token)),[]);
    assert.equal((await t.api('GET',filePath,undefined,owner.token)).status,403);
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[v,owner.id]);
    assert.deepEqual(ok(await t.api('GET',path,undefined,owner.token)),[]);
    assert.equal((await t.api('GET',filePath,undefined,owner.token)).status,404);
    assert.equal((await t.api('POST',path,input,driver.token)).status,403);
    const retained=await t.db.one<{status:string;invalidated_at:Date}>('select status,invalidated_at from fleet_odometer_evidence where id=$1',[eid]);
    assert.equal(retained?.status,'confirmed');assert.ok(retained?.invalidated_at);
  }finally{await t.close();}
});
