import test from 'node:test';
import assert from 'node:assert/strict';
import {privateReport,registerMiniSubscriptions} from '../src/services/miniSubscriptions.ts';
import {Router} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';
const id='12345678-1234-4234-8234-123456789abc';
const base={id,accountId:id,observedAt:100000,vehicle:'TRUCK',maker:'Volvo',model:'FH',blockLabel:'Неизвестный блок',part:'',route:'TRUCK_PORT',format:'UNKNOWN',origin:'AUTOCOM',outcome:'UNRECOGNIZED',kind:'OFFLINE_IMPORT',details:['Неизвестный формат'],apkVersion:2,location:null};
test('location is optional, bounded and linked to time',()=>{
 assert.equal(privateReport.safeParse(base).success,true);
 assert.equal(privateReport.safeParse({...base,location:{lat:59,lon:18,capturedAt:100000,accuracyM:300}}).success,true);
 assert.equal(privateReport.safeParse({...base,location:{lat:100,lon:18,capturedAt:100000,accuracyM:10}}).success,false);
 assert.equal(privateReport.safeParse({...base,location:{lat:59,lon:18,capturedAt:9000000,accuracyM:10}}).success,false);
 assert.equal(privateReport.safeParse({...base,ownerId:'another'}).success,false);
 assert.equal(privateReport.safeParse({...base,route:'TRAILER_SIDE'}).success,false);
});
test('account routes require session and grant requires admin',()=>{
 const r=new Router();registerMiniSubscriptions(r,{} as Db);
 assert.equal(r.match('GET','/api/me/mini-reports')?.route.auth,true);
 assert.equal(r.match('POST','/api/me/mini-subscription/key')?.route.auth,true);
 assert.deepEqual(r.match('POST','/api/admin/mini-subscriptions/123')?.route.auth,['admin']);
 assert.equal(r.match('DELETE','/api/me/mini-reports/123')?.route.auth,true);
});

test('optional garage reference belongs to truck reports only',()=>{
 assert.equal(privateReport.safeParse({...base,garageVehicleId:id}).success,true);
 assert.equal(privateReport.safeParse({...base,garageVehicleId:'bad'}).success,false);
 assert.equal(privateReport.safeParse({...base,vehicle:'TRAILER',route:'TRAILER_SIDE',garageVehicleId:id}).success,false);
 const r=new Router();registerMiniSubscriptions(r,{} as Db);
 assert.equal(r.match('GET','/api/me/mini-garage')?.route.auth,true);
 assert.equal(r.match('GET','/api/mini/garage')?.route.auth,false); // dedicated subscription credential in handler
});

test('order association is optional and mutually exclusive with garage',()=>{
 assert.equal(privateReport.safeParse({...base,diagnosticOrderId:id}).success,true);
 assert.equal(privateReport.safeParse({...base,diagnosticOrderId:'bad'}).success,false);
 assert.equal(privateReport.safeParse({...base,diagnosticOrderId:id,garageVehicleId:id}).success,false);
 const r=new Router();registerMiniSubscriptions(r,{} as Db);
 assert.equal(r.match('GET','/api/mini/orders')?.route.auth,false); // subscription credential checked in handler
});

test('independent trailer identity only for trailer reports',()=>{
 const trailer={...base,vehicle:'TRAILER',route:'TRAILER_SIDE',garageTrailerId:id};
 assert.equal(privateReport.safeParse(trailer).success,true);
 assert.equal(privateReport.safeParse({...base,garageTrailerId:id}).success,false);
 assert.equal(privateReport.safeParse({...trailer,diagnosticOrderId:id}).success,false);
 const r=new Router();registerMiniSubscriptions(r,{} as Db);
 for(const [m,p] of [['GET','/api/me/mini-trailers'],['POST','/api/me/mini-trailers'],['PATCH','/api/me/mini-trailers/'+id],['POST','/api/me/mini-trailers/'+id+'/archive']])
  assert.equal(r.match(m,p)?.route.auth,true);
 assert.equal(r.match('GET','/api/mini/trailers')?.route.auth,false);
});

 test('private trailer reports accept independently identified offline UDS CAN formats only on front/direct routes',()=>{
  for(const format of ['UDS_ISOTP','CAN_ENVELOPE_UDS','CAN_WINDOW_UDS']){
    const report={...base,vehicle:'TRAILER',format,garageTrailerId:id};
    for(const route of ['TRAILER_FRONT','TRAILER_DIRECT']) assert.equal(privateReport.safeParse({...report,route}).success,true);
    for(const route of ['TRAILER_SIDE','TRAILER_UNKNOWN','TRUCK_PORT']) assert.equal(privateReport.safeParse({...report,route}).success,false);
  }
});

test('basic field catalog uses dedicated Mini subscription route, not a professional repair entitlement',()=>{
 const r=new Router();registerMiniSubscriptions(r,{} as Db);
 assert.equal(r.match('GET','/api/mini/special-field-cards')?.route.auth,false);
 assert.equal(r.match('GET','/api/mini/special-field-cards/repair'),null);
});
