import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodePassportPage,decodePassportDetail,passportListPath,type PassportRow} from '../../web/src/screens/vehicleMaintenancePassportView.ts';

const vehicle='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
const row:PassportRow={source:'booking',id:'33333333-3333-4333-8333-333333333333',service:'service',finishedAt:'2026-11-20T12:00:00.123Z',outcome:'booking_closed'};
const cursor={at:'2026-11-20T12:00:00.123456Z',source:row.source,id:row.id};
const page={vehicleId:vehicle,scope:'closed_platform_records',installedPartsCoverage:'unavailable',mileageCoverage:'unavailable',items:[row],hasMore:true,nextCursor:cursor};
test('passport page requires exact scope, bounded unique rows and advancing cursor',()=>{
  assert.deepEqual(decodePassportPage(page,vehicle,1,null),{items:[row],nextCursor:cursor});
  assert.equal(decodePassportPage(page,other,1,null),null);
  assert.equal(decodePassportPage(page,vehicle,1,cursor),null);
  assert.equal(decodePassportPage({...page,items:[row,row]},vehicle,2,null),null);
  assert.equal(decodePassportPage({...page,nextCursor:{...cursor,at:'2026-02-30T12:00:00.123456Z'}},vehicle,1,null),null);
  assert.equal(decodePassportPage({...page,nextCursor:{...cursor,id:other}},vehicle,1,null),null);
  assert.equal(decodePassportPage({...page,hasMore:false},vehicle,1,null),null);
  assert.deepEqual(decodePassportPage({...page,hasMore:false,nextCursor:null,items:[]},vehicle,1,null),{items:[],nextCursor:null});
  const url=new URL(passportListPath(vehicle,25,cursor),'https://fixture.invalid');
  assert.equal(url.searchParams.get('cursorAt'),cursor.at);
  assert.equal(url.searchParams.get('cursorId'),row.id);
});
test('passport detail cannot substitute another vehicle or claim unsupported evidence',()=>{
  const detail={...row,vehicleId:vehicle,installedPartsCoverage:'unavailable',mileageCoverage:'unavailable',documentsCoverage:'unavailable',
    categoriesMayBeIncomplete:true,recordedWorkCategories:['Тормоза'],workEvidence:'recorded_categories_in_closed_booking',billedMinutes:null};
  assert.deepEqual(decodePassportDetail(detail,vehicle,row),{recordedWorkCategories:['Тормоза'],billedMinutes:null});
  for(const changed of [{vehicleId:other},{id:other},{outcome:'solved'},{installedPartsCoverage:'complete'},
    {recordedWorkCategories:['Тормоза','Тормоза']},{recordedWorkCategories:['private text']},{billedMinutes:60}])
    assert.equal(decodePassportDetail({...detail,...changed},vehicle,row),null);
  const master:PassportRow={...row,source:'order',service:'electric',outcome:'cause_found'};
  const masterDetail={...detail,...master,recordedWorkCategories:[],workEvidence:'unavailable',billedMinutes:90};
  assert.deepEqual(decodePassportDetail(masterDetail,vehicle,master),{recordedWorkCategories:[],billedMinutes:90});
  assert.equal(decodePassportDetail({...masterDetail,billedMinutes:17},vehicle,master),null);
});
