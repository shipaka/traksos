import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeMaintenanceDates,decodeReminderDays,maintenanceDateEdit,parseReminderDays,validMaintenanceDate}
  from '../../web/src/screens/fleetMaintenanceView.ts';

test('calendar input preserves civil dates and never invents deadlines',()=>{
  assert.equal(validMaintenanceDate('2028-02-29'),true);
  for(const date of ['2027-02-29','2026-04-31','0000-01-01','2026-12-7','2026-12-07T00:00:00Z'])
    assert.equal(validMaintenanceDate(date),false);
  assert.deepEqual(maintenanceDateEdit('maintenance','2028-02-29',undefined),
    {kind:'maintenance',dueOn:'2028-02-29',expectedRevisionId:null});
  const current=decodeMaintenanceDates({items:[{id:'9007199254740993',kind:'maintenance',dueOn:'2028-02-29',source:'owner_confirmed'}]})[0];
  assert.deepEqual(maintenanceDateEdit('maintenance','',current),
    {kind:'maintenance',dueOn:null,expectedRevisionId:'9007199254740993'});
  assert.throws(()=>maintenanceDateEdit('inspection','2028-02-29',current));
  assert.throws(()=>maintenanceDateEdit('maintenance','2027-02-29',current));
  assert.throws(()=>maintenanceDateEdit('maintenance','1899-12-31',current));
  assert.throws(()=>maintenanceDateEdit('maintenance','9999-12-25',current));
  assert.equal(maintenanceDateEdit('maintenance','1900-01-01',current).dueOn,'1900-01-01');
  assert.equal(maintenanceDateEdit('maintenance','9999-12-24',current).dueOn,'9999-12-24');
});

test('date response rejects duplicates, unconfirmed dates and unsafe revisions',()=>{
  const row={id:'1',kind:'inspection',dueOn:null,source:'owner_confirmed'};
  assert.deepEqual(decodeMaintenanceDates({items:[]}),[]);
  assert.deepEqual(decodeMaintenanceDates({items:[row]}),[row]);
  for(const items of [[row,row],[{...row,id:1}],[{...row,id:'0'}],[{...row,source:'unknown'}],
    [{...row,dueOn:'2026-02-30'}],[{...row,kind:'insurance'}]])
    assert.throws(()=>decodeMaintenanceDates({items}));
});

test('reminder edits require explicit bounded intervals and disable with empty input',()=>{
  assert.deepEqual(parseReminderDays(''),[]);
  assert.deepEqual(parseReminderDays('0, 7, 7, 366'),[366,7,0]);
  for(const input of ['1,','1.5','-1','367','1e2','1,,2',Array(13).fill('1').join(',')])
    assert.throws(()=>parseReminderDays(input));
  assert.deepEqual(decodeReminderDays({leadDays:[]}),[]);
  assert.deepEqual(decodeReminderDays({leadDays:[366,7,0]}),[366,7,0]);
  for(const leadDays of [[0,7],[7,7],[367],['7'],[null],null])
    assert.throws(()=>decodeReminderDays({leadDays}));
});

test('maintenance response respects server civil date and PostgreSQL bigint limits',()=>{
 const row={id:'9223372036854775807',kind:'maintenance',dueOn:'1900-01-01',source:'owner_confirmed'};
 assert.deepEqual(decodeMaintenanceDates({items:[row]}),[row]);
 assert.equal(decodeMaintenanceDates({items:[{...row,dueOn:'9999-12-24'}]})[0].dueOn,'9999-12-24');
 for(const patch of [{id:'9223372036854775808'},{id:'9999999999999999999'},{dueOn:'1899-12-31'},{dueOn:'9999-12-25'}])
   assert.throws(()=>decodeMaintenanceDates({items:[{...row,...patch}]}));
});
