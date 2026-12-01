import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarTaskScope,decodePreferences,taskOpenResult} from '../../web/src/screens/componentCalendarActionsView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const cap={organizationId:id(1),membershipId:id(2)};
const key=JSON.stringify([id(1),id(3),id(4),id(5),id(6)]);
test('task opening requires exact organization and configured revision',()=>{
  assert.equal(calendarTaskScope(key,id(1))?.policyRevisionId,id(6));
  assert.equal(calendarTaskScope(key,id(2)),null);
  assert.equal(calendarTaskScope(JSON.stringify([id(1),id(3),id(4),id(5),null]),id(1)),null);
  assert.ok(taskOpenResult({key,version:1,state:'planned',replayed:false},key));
  assert.equal(taskOpenResult({key,version:1,state:'completed',replayed:false},key),false);
});
test('preferences must match the current membership and absence is disabled',()=>{
  const row={...cap,revision:0,preferences:{inboxEnabled:false,dateLeadDays:[],mileageUpcoming:false,mileageReached:false}};
  assert.ok(decodePreferences(row,cap));
  assert.equal(decodePreferences({...row,membershipId:id(9)},cap),null);
  assert.equal(decodePreferences({...row,preferences:{...row.preferences,inboxEnabled:true}},cap),null);
});
